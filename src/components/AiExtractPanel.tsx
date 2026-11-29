"use client";

import { Check, Loader2, Sparkles, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { ExtractionSuggestion } from "@/server/ai/client";

interface ExtractResponse {
  suggestion?: ExtractionSuggestion;
  source?: string;
  warnings?: string[];
  error?: string;
}

/**
 * "Extract with AI" for the uploaded national card.
 *
 * The suggestion is shown as a reviewable card and applied ONLY when
 * the user clicks Apply — the wizard's fields are never silently
 * overwritten by a model. When the AI is unavailable (503), a plain
 * fallback notice says manual entry works as before; the form is
 * never blocked on the AI.
 */
export function AiExtractPanel({
  documentId,
  onApply,
}: {
  documentId?: string;
  onApply: (suggestion: ExtractionSuggestion) => void;
}) {
  const t = useTranslations("AiExtract");
  const tc = useTranslations("Credit");
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | "failed" | "done">("idle");
  const [suggestion, setSuggestion] = useState<ExtractionSuggestion | null>(null);
  const [droppedNationalId, setDroppedNationalId] = useState(false);

  if (!documentId) return null;

  async function extract() {
    setState("loading");
    setSuggestion(null);
    setDroppedNationalId(false);
    try {
      const res = await fetch(`/api/credit/documents/${documentId}/extract`, { method: "POST" });
      const data = (await res.json().catch(() => null)) as ExtractResponse | null;
      if (res.status === 503 || data?.error === "ai_unavailable") {
        setState("unavailable");
        return;
      }
      if (!res.ok || !data?.suggestion) {
        setState("failed");
        return;
      }
      setSuggestion(data.suggestion);
      setDroppedNationalId((data.warnings ?? []).includes("national_id_checksum_failed"));
      setState("done");
    } catch {
      setState("failed");
    }
  }

  const fields: { key: keyof ExtractionSuggestion; label: string }[] = [
    { key: "fullName", label: tc("fullName") },
    { key: "nationalId", label: tc("nationalId") },
    { key: "birthDate", label: tc("birthDate") },
  ];

  return (
    <div className="rounded-2xl border border-border p-4">
      <button
        type="button"
        disabled={state === "loading"}
        onClick={() => void extract()}
        className="inline-flex items-center gap-2 rounded-xl border border-teal px-4 py-2.5 text-sm font-semibold text-teal transition hover:bg-surface-muted disabled:opacity-50"
      >
        {state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {state === "loading" ? t("extracting") : t("extract")}
      </button>

      {state === "unavailable" && <p className="mt-3 text-sm text-muted">{t("unavailable")}</p>}
      {state === "failed" && <p className="mt-3 text-sm font-semibold text-red-600 dark:text-red-400">{t("failed")}</p>}

      {state === "done" && suggestion && (
        <div className="mt-4 rounded-2xl bg-surface-muted p-4">
          <p className="text-sm font-bold">{t("suggestionTitle")}</p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            {fields
              .filter((f) => suggestion[f.key])
              .map((f) => (
                <div key={f.key}>
                  <dt className="text-muted">{f.label}</dt>
                  <dd className="font-semibold" dir={f.key === "fullName" ? undefined : "ltr"}>
                    {suggestion[f.key]}
                  </dd>
                </div>
              ))}
          </dl>
          {droppedNationalId && <p className="mt-2 text-xs font-semibold text-accent">{t("droppedNationalId")}</p>}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onApply(suggestion);
                setState("idle");
                setSuggestion(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-4 py-2 text-sm font-semibold text-teal-foreground transition hover:opacity-90"
            >
              <Check className="h-4 w-4" />
              {t("apply")}
            </button>
            <button
              type="button"
              onClick={() => {
                setState("idle");
                setSuggestion(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2 text-sm font-semibold transition hover:bg-surface"
            >
              <X className="h-4 w-4" />
              {t("dismiss")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
