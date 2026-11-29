import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { initiateSubscriptionChangeGateway } from "@/server/payments/service";
import { ownMerchant } from "@/server/settlements";
import { enforceRateLimit } from "@/server/rate-limit";
import { subscriptionErrorResponse } from "@/server/subscription-http";
import { applyZeroChargeChange, changePlanFromBalance, previewPlanChange, evaluateSubscription } from "@/server/subscriptions";
import { store } from "@/server/store";

const bodySchema = z.object({
  planId: z.string().min(1),
  method: z.enum(["balance", "gateway"]),
  locale: z.enum(["fa", "en"]).default("fa"),
});

/**
 * Change plan mid-period with pro-rating. Balance: the pro-rated
 * charge (or excess credit) posts immediately. Gateway: a zero-charge
 * change applies immediately (nothing to pay); otherwise an intent
 * carrying the quoted charge is created and the callback applies
 * exactly that quote.
 */
export async function POST(req: Request) {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  // A plan change can charge the balance or start a gateway payment:
  // rate-limited per merchant (Phase 9).
  const limited = enforceRateLimit(`subscription-change:${merchant.id}`, 10, 10 * 60_000);
  if (limited) return limited;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  try {
    if (parsed.data.method === "balance") {
      const { subscription, quote } = await changePlanFromBalance({ merchantId: merchant.id, planId: parsed.data.planId });
      return NextResponse.json({ kind: "applied", subscription, quote }, { status: 200 });
    }
    // Gateway: price the change first — a downgrade with no charge
    // must not send the merchant to a gateway for 0 Toman.
    const sub = await evaluateSubscription(merchant.id, new Date());
    const plan = await store.getPlan(parsed.data.planId);
    if (sub && plan && sub.status === "active" && sub.planId !== plan.id) {
      const quote = await previewPlanChange(sub, plan, new Date());
      if (quote.charge === 0) {
        const result = await applyZeroChargeChange({ merchantId: merchant.id, planId: parsed.data.planId });
        return NextResponse.json({ kind: "applied", subscription: result.subscription, quote: result.quote }, { status: 200 });
      }
    }
    const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
    const { payUrl, charge } = await initiateSubscriptionChangeGateway({
      merchantId: merchant.id,
      planId: parsed.data.planId,
      locale: parsed.data.locale,
      callbackUrl,
    });
    return NextResponse.json({ kind: "redirect", payUrl, charge }, { status: 201 });
  } catch (error) {
    const response = subscriptionErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
