import { latePenalty } from "./installments";
import { assertMoney } from "./money";

/**
 * BNPL order domain — pure types + credit-usage math, unit-tested.
 *
 * Order state machine:
 *   payment_pending ── down payment verified / paid from wallet ──▶ active
 *   payment_pending ── gateway request failed ──▶ payment_failed ── retry ──▶ payment_pending
 *   payment_pending / payment_failed ──▶ cancelled (explicit user/admin action)
 *   active ── every installment paid (singly or via payoff) ──▶ completed
 *
 * A gateway *callback* failure (user pressed "cancel" at the gateway)
 * does NOT move the order: it stays payment_pending with a retry CTA.
 * Only a failed gateway *request* (we could not even create the
 * payment) marks payment_failed. Neither path posts ledger entries or
 * consumes credit — credit is consumed exactly once, at activation.
 *
 * Phase 4 — derived installment state:
 * An unpaid installment past its due date is OVERDUE, but that is a
 * *derived* state, computed lazily at read time from (status, dueDate,
 * today) — exactly like subscription expiry in a lazy-expiry design.
 * The stored status is only ever "unpaid" | "paid"; there is no nightly
 * sweep flipping rows to "overdue", and no stored penalty field that
 * grows over time. The late penalty is derived with the engine's
 * latePenalty() as of the read/payment moment; the only penalty ever
 * persisted is the one actually PAID (penaltyPaid on the installment).
 */

export type OrderStatus = "payment_pending" | "active" | "payment_failed" | "cancelled" | "completed" | "refunded";
export type InstallmentStatus = "unpaid" | "paid" | "overdue";

/** How an installment was settled: a single payment, or an early payoff of the whole order. */
export type InstallmentPaidMethod = "wallet" | "gateway" | "payoff";

export interface OrderInstallment {
  index: number; // 1-based
  amount: number; // integer Toman
  dueDate: string; // ISO timestamp
  status: InstallmentStatus;
  paidAt?: string; // ISO timestamp
  /** Total actually paid (amount + penalty), integer Toman. Set when paid. */
  paidAmount?: number;
  /** Late penalty actually paid, integer Toman. Set when paid (0 when on time). */
  penaltyPaid?: number;
  paidMethod?: InstallmentPaidMethod;
}

export interface Order {
  id: string;
  userId: string;
  merchantId: string;
  productId: string;
  /** Full product price, integer Toman. */
  totalPrice: number;
  /** Cash paid up front (via gateway or wallet), integer Toman. */
  downPayment: number;
  downPaymentPercent: number;
  /** Financed base = totalPrice − downPayment (before fee). */
  financedAmount: number;
  /** Service fee from the installment engine, integer Toman. */
  fee: number;
  /**
   * Phase 6: the merchant's commission percent SNAPSHOTTED at purchase
   * time (from the merchant's subscription plan). Activation and
   * reconciliation both read this snapshot, so a later plan change
   * never rewrites this order's books. Optional only so pre-Phase-6
   * fixtures keep compiling; every order created by the service sets it.
   */
  commissionPercent?: number;
  months: number;
  status: OrderStatus;
  schedule: OrderInstallment[];
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

/** Total the customer owes over the schedule: financed base + service fee. */
export function orderFinancedTotal(order: Pick<Order, "financedAmount" | "fee">): number {
  return order.financedAmount + order.fee;
}

/** Sum of the amounts of an order's UNPAID installments — what is still owed on it. */
export function outstandingAmount(order: Pick<Order, "schedule">): number {
  return order.schedule.reduce((sum, i) => (i.status === "paid" ? sum : sum + i.amount), 0);
}

/** True when every installment of the order has been paid. */
export function isFullyPaid(order: Pick<Order, "schedule">): boolean {
  return order.schedule.length > 0 && order.schedule.every((i) => i.status === "paid");
}

/**
 * Credit in use — THE single derived definition (Phase 4):
 *
 *   usedCredit = Σ amounts of UNPAID installments across ACTIVE orders
 *
 * Before anything is paid this equals the financed total of active
 * orders (the schedule sums exactly to it), so Phase 3 semantics are
 * preserved. Each installment payment releases exactly that
 * installment's amount of credit; a completed order releases all of it.
 * Pending/failed orders reserve nothing — they may never activate,
 * and reserving against them would double-count on retry.
 */
export function usedCredit(orders: readonly Order[]): number {
  return orders
    .filter((o) => o.status === "active")
    .reduce((sum, o) => sum + outstandingAmount(o), 0);
}

/* ------------------------------------------------------------------ */
/* Derived installment state (Phase 4)                                 */
/* ------------------------------------------------------------------ */

/** Display/derived state of one installment at a moment in time. */
export type InstallmentState = "paid" | "overdue" | "due_soon" | "upcoming";

/** An unpaid installment counts as "due soon" this many days before its due date. */
export const DUE_SOON_DAYS = 3;

const DAY_MS = 86_400_000;

function wholeDaysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.floor((b - a) / DAY_MS);
}

/** Whole days from `asOf` until the due date (negative when overdue). */
export function daysUntilDue(installment: Pick<OrderInstallment, "dueDate">, asOf: Date): number {
  return wholeDaysBetween(asOf, new Date(installment.dueDate));
}

/**
 * The derived state of an installment at `asOf`. "overdue" is computed
 * here, at read time — it is never written back to the stored status.
 */
export function deriveInstallmentState(
  installment: Pick<OrderInstallment, "status" | "dueDate">,
  asOf: Date,
): InstallmentState {
  if (installment.status === "paid") return "paid";
  const days = daysUntilDue(installment, asOf);
  if (days < 0) return "overdue";
  if (days <= DUE_SOON_DAYS) return "due_soon";
  return "upcoming";
}

/**
 * Late penalty accrued on an installment as of `asOf`, via the Phase 1
 * engine. Derived, never stored; 0 for paid installments (their real,
 * paid penalty lives on penaltyPaid) and 0 when not yet late.
 */
export function installmentPenalty(installment: Pick<OrderInstallment, "status" | "dueDate" | "amount">, asOf: Date): number {
  if (installment.status === "paid") return 0;
  return latePenalty({
    dueDate: new Date(installment.dueDate),
    paidDate: asOf,
    installmentAmount: installment.amount,
  });
}

/**
 * Early-payoff total for an order as of `asOf`: every unpaid
 * installment's amount plus the penalty accrued on the overdue ones.
 * Future installments carry NO extra charge and there is NO fee rebate
 * for paying early — the service fee was earned at purchase time. This
 * is a deliberately simple, documented model (see README, Phase 4).
 */
export function payoffTotal(order: Pick<Order, "schedule">, asOf: Date): number {
  return order.schedule.reduce(
    (sum, i) => (i.status === "paid" ? sum : sum + i.amount + installmentPenalty(i, asOf)),
    0,
  );
}

/** Remaining spendable credit. Never negative. */
export function availableCredit(creditLimit: number, orders: readonly Order[]): number {
  assertMoney(creditLimit, "creditLimit");
  return Math.max(0, creditLimit - usedCredit(orders));
}

/** Can this purchase's financed total fit in the remaining credit? */
export function canAfford(creditLimit: number, orders: readonly Order[], financedTotal: number): boolean {
  assertMoney(financedTotal, "financedTotal");
  return financedTotal <= availableCredit(creditLimit, orders);
}

/** Merchant commission split for an order, integer Toman (rounded once). */
export function commissionSplit(totalPrice: number, commissionPercent: number): { commission: number; merchantAmount: number } {
  assertMoney(totalPrice, "totalPrice");
  if (!Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) {
    throw new RangeError(`commissionPercent must be between 0 and 100, got: ${commissionPercent}`);
  }
  const commission = Math.round((totalPrice * commissionPercent) / 100);
  return { commission, merchantAmount: totalPrice - commission };
}
