import { NextResponse } from "next/server";
import { canTransition } from "@/lib/credit";
import { requireApiRole, serializeApplication, touch } from "@/server/credit";
import { store } from "@/server/store";

/**
 * Admin detail for one application, documents included.
 * Opening a submitted application moves it to under_review — the
 * reviewer has picked it up (submitted -> under_review transition).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const app = await store.getCreditApplication(id);
  if (!app) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (canTransition(app.status, "under_review")) {
    app.status = "under_review";
    await touch(app);
  }
  const user = await store.findUserById(app.userId);
  return NextResponse.json({
    application: serializeApplication(app),
    userCreditLimit: user?.creditLimit ?? null,
  });
}
