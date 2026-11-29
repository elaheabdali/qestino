import { NextResponse } from "next/server";
import { SubscriptionError } from "@/server/subscriptions";

/** Map a SubscriptionError to its HTTP response (shared by the subscription routes). */
export function subscriptionErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof SubscriptionError)) return null;
  const status =
    error.code === "merchant_not_found" || error.code === "plan_not_found" || error.code === "no_subscription"
      ? 404
      : error.code === "insufficient_balance"
        ? 402
        : error.code === "plan_inactive"
          ? 422
          : 409;
  return NextResponse.json({ error: error.code }, { status });
}
