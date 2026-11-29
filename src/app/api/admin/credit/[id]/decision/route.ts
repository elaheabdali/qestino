import { NextResponse } from "next/server";
import { z } from "zod";
import { CreditDecisionException, decideCreditApplication, requireApiRole, serializeApplication } from "@/server/credit";
import { store } from "@/server/store";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), creditLimit: z.number().int().positive().max(10_000_000_000) }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
]);

/**
 * Admin decision on an application — a thin route over
 * decideCreditApplication (server/credit.ts), which owns the state
 * transition, the credit limit and the customer notification.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const { id } = await params;
  try {
    const app = await decideCreditApplication({
      adminId: auth.session.userId,
      applicationId: id,
      action: parsed.data.action,
      creditLimit: parsed.data.action === "approve" ? parsed.data.creditLimit : undefined,
      reason: parsed.data.action === "reject" ? parsed.data.reason : undefined,
    });
    return NextResponse.json({ application: serializeApplication(app) });
  } catch (error) {
    if (error instanceof CreditDecisionException) {
      if (error.code === "not_found") return NextResponse.json({ error: "not_found" }, { status: 404 });
      return NextResponse.json(
        { error: "invalid_state", status: (await store.getCreditApplication(id))?.status },
        { status: 409 },
      );
    }
    throw error;
  }
}
