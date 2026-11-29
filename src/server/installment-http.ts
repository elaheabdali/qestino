import { NextResponse } from "next/server";
import { InstallmentError } from "@/server/payments/service";

/** Shared HTTP mapping for installment/payoff domain errors. */
export function installmentErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof InstallmentError)) return null;
  const status =
    error.code === "order_not_found" || error.code === "installment_not_found"
      ? 404
      : error.code === "already_paid" || error.code === "already_completed"
        ? 409
        : error.code === "insufficient_wallet"
          ? 402
          : 422; // order_not_active
  return NextResponse.json({ error: error.code }, { status });
}
