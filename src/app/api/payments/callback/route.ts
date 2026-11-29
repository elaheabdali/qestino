import { NextResponse } from "next/server";
import { handlePaymentCallback } from "@/server/payments/service";
import { PaymentError } from "@/server/payments/provider";

/**
 * The one callback every gateway returns to:
 *   GET /api/payments/callback?Authority=…&Status=OK|NOK
 *
 * Verification happens server-side in the payment service and is
 * idempotent — replaying this URL (refresh, gateway retry) returns the
 * stored result and posts nothing twice. The payer is then redirected
 * to the page they came from: the wallet for top-ups, the order for
 * down payments, with a success/failed flag for the UI.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const authority = url.searchParams.get("Authority") ?? "";
  const status = url.searchParams.get("Status") ?? "NOK";
  const origin = url.origin;

  // Query-param validation (Phase 9): a real gateway authority is a
  // short token. An over-long or empty one can never resolve to an
  // intent, so it takes the same failed-payment path an unknown
  // authority takes — without a pointless unbounded lookup.
  if (authority.length === 0 || authority.length > 128) {
    return NextResponse.redirect(`${origin}/fa/dashboard/wallet?payment=failed`);
  }

  try {
    const outcome = await handlePaymentCallback(authority, status);
    const { intent } = outcome;
    const flag = outcome.kind === "verified" ? "success" : "failed";
    const target =
      intent.purpose === "wallet_topup"
        ? `/${intent.locale}/dashboard/wallet?payment=${flag}`
        : intent.purpose === "installment_payment"
          ? `/${intent.locale}/dashboard/installments?payment=${flag}`
          : intent.purpose === "subscription_purchase" || intent.purpose === "subscription_change"
            ? `/${intent.locale}/merchant/subscription?payment=${flag}`
            : `/${intent.locale}/dashboard/orders/${intent.refId}?payment=${flag}`;
    return NextResponse.redirect(`${origin}${target}`);
  } catch (error) {
    if (error instanceof PaymentError && error.code === "unknown_authority") {
      return NextResponse.redirect(`${origin}/fa/dashboard/wallet?payment=failed`);
    }
    throw error;
  }
}
