import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { dataUrlByteSize, validateDocument, type CreditDocument } from "@/lib/credit";
import { getOrCreateDraft, requireApiRole, touch } from "@/server/credit";

const bodySchema = z.object({
  kind: z.enum(["national_card", "payslip", "bank_statement"]),
  name: z.string().min(1).max(200),
  mime: z.string().min(1).max(100),
  size: z.number().int().min(1),
  dataUrl: z.string().min(1),
});

/**
 * Upload one document to the customer's draft application.
 * The file travels as a data URL (demo storage — see README Phase 2);
 * mime and size are validated on the server, and the declared size is
 * cross-checked against the actual payload size.
 */
export async function POST(req: Request) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const { kind, name, mime, size, dataUrl } = parsed.data;

  const validation = validateDocument({ mime, size });
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 422 });
  }
  if (!dataUrl.startsWith(`data:${mime};base64,`)) {
    return NextResponse.json({ error: "data_url_mismatch" }, { status: 422 });
  }
  const actualSize = dataUrlByteSize(dataUrl);
  if (Math.abs(actualSize - size) > 1024) {
    return NextResponse.json({ error: "size_mismatch" }, { status: 422 });
  }

  const app = await getOrCreateDraft(auth.session);
  if (app.status !== "draft") {
    return NextResponse.json({ error: "not_editable", status: app.status }, { status: 409 });
  }
  // One live document per kind: re-uploading a kind replaces the old file.
  app.documents = app.documents.filter((d) => d.kind !== kind);
  const document: CreditDocument = {
    id: randomUUID(),
    kind,
    name,
    size,
    mime,
    dataUrl,
    uploadedAt: new Date().toISOString(),
  };
  app.documents.push(document);
  await touch(app);
  const meta = {
    id: document.id,
    kind: document.kind,
    name: document.name,
    size: document.size,
    mime: document.mime,
    uploadedAt: document.uploadedAt,
  };
  return NextResponse.json({ document: meta }, { status: 201 });
}
