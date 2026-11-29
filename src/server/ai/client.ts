import { z } from "zod";
import { validateNationalCode } from "@/lib/credit";

/**
 * Phase 6 — AI document extraction client.
 *
 * An OpenAI-compatible chat-completions client (env-configured, the
 * same pattern discipline as the payment providers): any endpoint
 * that speaks the OpenAI wire format works — AI_BASE_URL / AI_MODEL /
 * AI_API_KEY, configured at deploy time (Phase 7). The key never
 * leaves the server; routes call this module, browsers never see it.
 *
 * Failure is a typed, expected outcome, not an exception leak: every
 * failure mode (not configured, network error, timeout, non-200,
 * malformed JSON, schema mismatch) becomes AiUnavailableError, which
 * the route maps to 503 { error: "ai_unavailable" } and the wizard
 * turns into a "type it manually" fallback notice. Manual entry is
 * never blocked by the AI being down.
 *
 * Field-level honesty: the extracted nationalId is only suggested if
 * it passes the real Iranian national-code checksum (Phase 2). A
 * misread digit produces a dropped field + a warning, never a
 * silently wrong prefill.
 */

export class AiUnavailableError extends Error {
  readonly code = "ai_unavailable" as const;
  constructor(reason: string) {
    super(`ai_unavailable: ${reason}`);
    this.name = "AiUnavailableError";
  }
}

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

/** Read the config at call time (never at module load) so tests and deploys can set env freely. */
export function getAiConfig(): AiConfig | null {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (process.env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    model: process.env.AI_MODEL ?? "gpt-4o-mini",
  };
}

const extractionSchema = z
  .object({
    fullName: z.string().trim().min(1).optional(),
    nationalId: z.string().trim().min(1).optional(),
    birthDate: z.string().trim().min(1).optional(),
  })
  .refine((v) => v.fullName !== undefined || v.nationalId !== undefined || v.birthDate !== undefined, {
    message: "empty extraction",
  });

export type ExtractionSuggestion = z.infer<typeof extractionSchema>;

export interface ExtractionResult {
  suggestion: ExtractionSuggestion;
  /** True when a nationalId was extracted but dropped for failing the checksum. */
  nationalIdDropped: boolean;
}

const EXTRACTION_PROMPT =
  "You are reading an Iranian national ID card (کارت ملی) image. Extract the fields and reply with ONLY a JSON object, no markdown fences, no explanation: " +
  '{"fullName": string, "nationalId": string, "birthDate": string}. ' +
  "nationalId must be exactly the 10 digits of the national code, in Latin digits. " +
  "birthDate must be the Jalali date of birth as printed, formatted YYYY/MM/DD. " +
  "Omit any field you cannot read confidently.";

/**
 * Parse + validate a model response body. Pure and exported for tests:
 * strips markdown fences, JSON-parses, schema-validates, and drops a
 * checksum-failing nationalId instead of suggesting a wrong value.
 */
export function parseExtractionContent(content: string): ExtractionResult {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  let raw: unknown;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new AiUnavailableError("invalid_json");
  }
  const parsed = extractionSchema.safeParse(raw);
  if (!parsed.success) throw new AiUnavailableError("schema_mismatch");
  const suggestion: ExtractionSuggestion = { ...parsed.data };
  let nationalIdDropped = false;
  if (suggestion.nationalId !== undefined) {
    // Normalise Persian/Arabic digits before the checksum, like the wizard does.
    const latin = suggestion.nationalId
      .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/\D/g, "");
    if (validateNationalCode(latin)) {
      suggestion.nationalId = latin;
    } else {
      delete suggestion.nationalId;
      nationalIdDropped = true;
    }
  }
  return { suggestion, nationalIdDropped };
}

const REQUEST_TIMEOUT_MS = 20_000;

/** Extract { fullName, nationalId, birthDate } from a national-card image data URL. */
export async function extractNationalCardFields(dataUrl: string): Promise<ExtractionResult> {
  const config = getAiConfig();
  if (!config) throw new AiUnavailableError("not_configured");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: EXTRACTION_PROMPT },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new AiUnavailableError(`http_${res.status}`);
    const json = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: unknown } }[];
    } | null;
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new AiUnavailableError("empty_response");
    return parseExtractionContent(content);
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    throw new AiUnavailableError(error instanceof Error && error.name === "AbortError" ? "timeout" : "request_failed");
  } finally {
    clearTimeout(timeout);
  }
}
