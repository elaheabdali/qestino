import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { evaluateSubscription } from "@/server/subscriptions";
import { store } from "@/server/store";

/**
 * Admin plans overview: every plan, plus every merchant's subscription
 * — each lazily evaluated at read time, so an admin opening this page
 * sees (and triggers) the same expiry/auto-renew the merchant would.
 */
export async function GET() {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const now = new Date();
  const subscriptions: { merchant: { id: string; nameFa: string; nameEn: string }; subscription: Awaited<ReturnType<typeof evaluateSubscription>> | null }[] = [];
  for (const merchant of await store.listMerchants()) {
    subscriptions.push({
      merchant: { id: merchant.id, nameFa: merchant.nameFa, nameEn: merchant.nameEn },
      subscription: (await evaluateSubscription(merchant.id, now)) ?? null,
    });
  }
  return NextResponse.json({ plans: await store.listPlans(), subscriptions });
}
