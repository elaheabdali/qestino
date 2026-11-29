import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { initiateSubscriptionGatewayPurchase } from "@/server/payments/service";
import { ownMerchant } from "@/server/settlements";
import { enforceRateLimit } from "@/server/rate-limit";
import { subscriptionErrorResponse } from "@/server/subscription-http";
import { purchaseSubscriptionFromBalance } from "@/server/subscriptions";

const bodySchema = z.object({
  planId: z.string().min(1),
  method: z.enum(["balance", "gateway"]),
  locale: z.enum(["fa", "en"]).default("fa"),
});

/**
 * Buy (or restart) a subscription. Balance: charged from the merchant's
 * derived settled balance in one posting. Gateway: a PaymentIntent is
 * created and the client redirects to payUrl; the shared callback
 * applies the purchase exactly once.
 */
export async function POST(req: Request) {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  // A purchase charges the balance or starts a gateway payment:
  // rate-limited per merchant (Phase 9).
  const limited = enforceRateLimit(`subscription-purchase:${merchant.id}`, 10, 10 * 60_000);
  if (limited) return limited;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  try {
    if (parsed.data.method === "balance") {
      const subscription = await purchaseSubscriptionFromBalance({ merchantId: merchant.id, planId: parsed.data.planId });
      return NextResponse.json({ kind: "applied", subscription }, { status: 201 });
    }
    const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
    const { payUrl } = await initiateSubscriptionGatewayPurchase({
      merchantId: merchant.id,
      planId: parsed.data.planId,
      locale: parsed.data.locale,
      callbackUrl,
    });
    return NextResponse.json({ kind: "redirect", payUrl }, { status: 201 });
  } catch (error) {
    const response = subscriptionErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
