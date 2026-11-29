import { NextResponse } from "next/server";
import { AiUnavailableError, extractNationalCardFields } from "@/server/ai/client";
import { requireApiRole } from "@/server/credit";
import { store } from "@/server/store";

/**
 * AI extraction for one of the customer's own documents.
 * Owner-only by construction: the document is looked up inside the
 * signed-in customer's own application, so another user's document id
 * simply does not exist here. Only the national card, only images.
 *
 * The result is a SUGGESTION — the wizard shows it and the user
 * applies it explicitly; nothing is written to the application here.
 * When the AI is not configured or fails, the answer is
 * 503 { error: "ai_unavailable" } and manual entry carries on.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const app = await store.getCreditApplicationByUser(auth.session.userId);
  const doc = app?.documents.find((d) => d.id === id);
  if (!app || !doc) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (doc.kind !== "national_card") {
    return NextResponse.json({ error: "unsupported_document" }, { status: 422 });
  }
  if (!doc.mime.startsWith("image/")) {
    return NextResponse.json({ error: "unsupported_document" }, { status: 422 });
  }

  try {
    const { suggestion, nationalIdDropped } = await extractNationalCardFields(doc.dataUrl);
    return NextResponse.json({
      suggestion,
      source: "ai",
      ...(nationalIdDropped ? { warnings: ["national_id_checksum_failed"] } : {}),
    });
  } catch (error) {
    if (error instanceof AiUnavailableError) {
      return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
    }
    throw error;
  }
}
