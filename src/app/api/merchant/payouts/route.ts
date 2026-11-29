import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { settlementErrorResponse } from "@/server/settlement-http";
import { ownMerchant, requestPayout } from "@/server/settlements";
import { enforceRateLimit } from "@/server/rate-limit";
import { store } from "@/server/store";

/** The signed-in merchant's own payout requests. */
export async function GET() {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  return NextResponse.json({ payouts: await store.listPayoutRequests(merchant.id) });
}

const bodySchema = z.object({ amount: z.number().int().positive() });

/** Request a payout against the merchant's derived available (settled) balance. */
export async function POST(req: Request) {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  // A payout request starts a money movement: rate-limited (Phase 9).
  const limited = enforceRateLimit(`payout:${merchant.id}`, 10, 10 * 60_000);
  if (limited) return limited;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  try {
    const payout = await requestPayout({ merchantId: merchant.id, amount: parsed.data.amount });
    return NextResponse.json({ payout }, { status: 201 });
  } catch (error) {
    const mapped = settlementErrorResponse(error);
    if (mapped) return mapped;
    throw error;
  }
}
