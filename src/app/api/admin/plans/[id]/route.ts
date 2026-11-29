import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { store } from "@/server/store";

const bodySchema = z.object({
  nameFa: z.string().trim().min(1).max(60).optional(),
  nameEn: z.string().trim().min(1).max(60).optional(),
  price: z.number().int().positive().max(1_000_000_000).optional(),
  commissionPercent: z.number().min(0).max(100).optional(),
  active: z.boolean().optional(),
});

/**
 * Edit a plan. Price/commission changes apply to FUTURE purchases and
 * renewals: existing subscriptions keep their lastPricePaid basis and
 * existing orders keep their snapshotted commission.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const { id } = await params;
  const plan = await store.getPlan(id);
  if (!plan) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const updated = { ...plan, ...parsed.data };
  await store.savePlan(updated);
  return NextResponse.json({ plan: updated });
}
