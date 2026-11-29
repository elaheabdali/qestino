import { deriveBalance, merchantAccount, sumEntries, type LedgerEntry } from "./ledger";
import { assertMoney } from "./money";
import type { Order } from "./orders";

/**
 * Phase 5 — settlement, payout and refund math. Pure functions over
 * ledger entries, unit-tested; the server service (server/settlements.ts)
 * is the only writer.
 *
 * Settlement model:
 *   At order activation (Phase 3) the merchant share (price − commission)
 *   and the platform fee are posted as PENDING credits. Pending money is
 *   an obligation, not a balance: deriveBalance counts settled entries
 *   only. An admin settlement batch flips a set of pending merchant-share
 *   entries to settled. That status flip — plus stamping settlementId —
 *   is the ONE mutation the ledger ever allows: amount, account and
 *   direction are immutable, because changing them would rewrite history
 *   instead of appending to it. Settled money is never edited either;
 *   corrections (refunds, clawbacks) are always NEW offsetting entries.
 *
 * Merchant available balance:
 *   available = deriveBalance(merchant:<id>)
 *             = Σ settled credits (settled shares)
 *             − Σ settled debits (approved payouts + refund clawbacks)
 *   Payout approvals post a settled debit on the same account, so the
 *   available balance is just the derived balance — no separate field.
 */

export interface MerchantFinance {
  /** Gross sales over active/completed/refunded orders (Σ totalPrice). */
  totalSales: number;
  /** Merchant share still pending settlement (Σ pending credits). */
  pendingSettlement: number;
  /** Settled balance available for payout (derived; includes payout/clawback debits). */
  availableBalance: number;
  /** Commission charged on the merchant's orders (Σ share-complement of totalPrice). */
  commissionPaid: number;
}

export function merchantFinance(entries: readonly LedgerEntry[], orders: readonly Order[], merchantId: string): MerchantFinance {
  const account = merchantAccount(merchantId);
  const own = orders.filter((o) => o.merchantId === merchantId && o.status !== "payment_pending" && o.status !== "payment_failed" && o.status !== "cancelled");
  const totalSales = own.reduce((sum, o) => sum + o.totalPrice, 0);
  // Commission actually booked for this merchant = the platform-fee
  // entries of its orders (pending or settled; refunded ones excluded).
  const orderIds = new Set(own.map((o) => o.id));
  const commissionPaid = entries
    .filter((e) => e.accountId === "platform:fees" && e.refType === "order" && orderIds.has(e.refId) && e.status !== "refunded")
    .reduce((sum, e) => sum + e.amount, 0);
  return {
    totalSales,
    pendingSettlement: sumEntries(entries, account, { status: "pending", direction: "credit" }),
    availableBalance: deriveBalance(entries, account),
    commissionPaid,
  };
}

/** Pending merchant-share entries (order credits) that a settlement batch may flip. */
export function pendingShareEntries(entries: readonly LedgerEntry[], merchantId: string): LedgerEntry[] {
  return entries.filter(
    (e) => e.accountId === merchantAccount(merchantId) && e.status === "pending" && e.direction === "credit" && e.refType === "order",
  );
}

/* ------------------------------------------------------------------ */
/* Refund model (Phase 5)                                              */
/* ------------------------------------------------------------------ */

/**
 * Refund model — stated plainly, in the UI and here:
 *
 *   The customer's wallet is credited back the down payment plus the
 *   amounts of the installments they already paid. Penalties they paid
 *   are NOT refunded — a penalty was the price of paying late, and it
 *   stays earned. Unpaid installments are voided by the order becoming
 *   `refunded` (usedCredit only counts active orders, so all of the
 *   order's remaining credit is released at once).
 *
 *   The merchant share and the platform fee are reversed according to
 *   their state at refund time:
 *     - still PENDING  → the entry itself is voided (status → refunded;
 *                        it never counted toward any balance)
 *     - already SETTLED → money already moved, so a settled clawback
 *                        DEBIT of the same amount is posted on the same
 *                        account (history is offset, never edited)
 */
export interface RefundBreakdown {
  /** Credited back to the customer's wallet. */
  walletCredit: number;
  downPayment: number;
  /** Σ amounts (principal+fee portions, penalties excluded) of paid installments. */
  paidInstallments: number;
  /** Penalties the customer paid — explicitly NOT refunded. */
  penaltiesKept: number;
  merchantShare: number;
  merchantShareState: "pending" | "settled" | "missing";
  platformFee: number;
  platformFeeState: "pending" | "settled" | "missing";
}

export function findOrderEntry(entries: readonly LedgerEntry[], orderId: string, kind: "merchant" | "fees"): LedgerEntry | undefined {
  return entries.find((e) => e.idempotencyKey === `order:${orderId}:${kind}`);
}

export function refundBreakdown(order: Order, entries: readonly LedgerEntry[]): RefundBreakdown {
  const paid = order.schedule.filter((i) => i.status === "paid");
  const paidInstallments = paid.reduce((sum, i) => sum + i.amount, 0);
  const penaltiesKept = paid.reduce((sum, i) => sum + (i.penaltyPaid ?? 0), 0);
  const share = findOrderEntry(entries, order.id, "merchant");
  const fee = findOrderEntry(entries, order.id, "fees");
  const stateOf = (e: LedgerEntry | undefined): "pending" | "settled" | "missing" =>
    !e ? "missing" : e.status === "settled" ? "settled" : "pending";
  return {
    walletCredit: order.downPayment + paidInstallments,
    downPayment: order.downPayment,
    paidInstallments,
    penaltiesKept,
    merchantShare: share?.amount ?? 0,
    merchantShareState: stateOf(share),
    platformFee: fee?.amount ?? 0,
    platformFeeState: stateOf(fee),
  };
}

/** A payout may be requested/decided only against the derived available balance. */
export function assertPayoutAmount(amount: number, availableBalance: number): number {
  assertMoney(amount, "amount");
  if (amount <= 0) throw new RangeError("payout amount must be positive");
  if (amount > availableBalance) throw new RangeError("payout amount exceeds available balance");
  return amount;
}
