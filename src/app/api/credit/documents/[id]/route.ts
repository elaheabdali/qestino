import { NextResponse } from "next/server";
import { getOrCreateDraft, requireApiRole, touch } from "@/server/credit";

/** Remove one document from the customer's own draft. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const app = await getOrCreateDraft(auth.session);
  if (app.status !== "draft") {
    return NextResponse.json({ error: "not_editable", status: app.status }, { status: 409 });
  }
  const before = app.documents.length;
  app.documents = app.documents.filter((d) => d.id !== id);
  if (app.documents.length === before) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  await touch(app);
  return NextResponse.json({ ok: true });
}
