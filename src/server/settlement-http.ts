import { NextResponse } from "next/server";
import { SettlementError } from "@/server/settlements";

/** Shared HTTP mapping for Phase 5 settlement/payout/refund domain errors. */
export function settlementErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof SettlementError)) return null;
  const status =
    error.code === "merchant_not_found" || error.code === "payout_not_found" || error.code === "order_not_found"
      ? 404
      : error.code === "already_decided" || error.code === "already_refunded"
        ? 409
        : error.code === "exceeds_balance"
          ? 402
          : 422; // nothing_to_settle, invalid_amount, note_required, order_not_active
  return NextResponse.json({ error: error.code }, { status });
}
