import { NextResponse } from "next/server";
import { z } from "zod";
import { canTransition, type CreditStatus } from "@/lib/credit";
import { requireApiRole, serializeApplication, touch } from "@/server/credit";
import { store } from "@/server/store";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), creditLimit: z.number().int().positive().max(10_000_000_000) }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
]);

/**
 * Admin decision on an application.
 * Approve: status -> approved and the limit lands on the user record —
 * that limit is what later phases spend against.
 * Reject: a reason is mandatory and shown to the customer.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const { id } = await params;
  const app = store.getCreditApplication(id);
  if (!app) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const target: CreditStatus = parsed.data.action === "approve" ? "approved" : "rejected";
  // A decision straight from the queue (status submitted) passes through
  // under_review first, so the state machine has no skipped states.
  if (app.status === "submitted" && canTransition(app.status, "under_review")) {
    app.status = "under_review";
  }
  if (!canTransition(app.status, target)) {
    return NextResponse.json({ error: "invalid_state", status: app.status }, { status: 409 });
  }

  app.status = target;
  app.adminDecision = {
    creditLimit: parsed.data.action === "approve" ? parsed.data.creditLimit : undefined,
    reason: parsed.data.action === "reject" ? parsed.data.reason : undefined,
    decidedBy: auth.session.userId,
    decidedAt: new Date().toISOString(),
  };
  if (parsed.data.action === "approve") {
    store.setUserCreditLimit(app.userId, parsed.data.creditLimit);
  }
  touch(app);
  return NextResponse.json({ application: serializeApplication(app) });
}
