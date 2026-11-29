import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { ownMerchant } from "@/server/settlements";
import { getSubscriptionOverview } from "@/server/subscriptions";

/**
 * The merchant's subscription overview: current subscription (lazily
 * evaluated — opening this may auto-renew or expire it), plans,
 * per-plan purchase/change previews priced at this moment, history
 * and the available balance.
 */
export async function GET() {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  const overview = await getSubscriptionOverview(merchant.id, new Date());
  return NextResponse.json({ merchant, ...overview });
}
