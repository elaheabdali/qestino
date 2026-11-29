import { assertMoney } from "./money";

/**
 * BNPL order domain — pure types + credit-usage math, unit-tested.
 *
 * Order state machine:
 *   payment_pending ── down payment verified / paid from wallet ──▶ active
 *   payment_pending ── gateway request failed ──▶ payment_failed ── retry ──▶ payment_pending
 *   payment_pending / payment_failed ──▶ cancelled (explicit user/admin action)
 *
 * A gateway *callback* failure (user pressed "cancel" at the gateway)
 * does NOT move the order: it stays payment_pending with a retry CTA.
 * Only a failed gateway *request* (we could not even create the
 * payment) marks payment_failed. Neither path posts ledger entries or
 * consumes credit — credit is consumed exactly once, at activation.
 */

export type OrderStatus = "payment_pending" | "active" | "payment_failed" | "cancelled";
export type InstallmentStatus = "unpaid" | "paid" | "overdue";

export interface OrderInstallment {
  index: number; // 1-based
  amount: number; // integer Toman
  dueDate: string; // ISO timestamp
  status: InstallmentStatus;
  paidAt?: string; // ISO timestamp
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

/**
 * Credit in use = financed totals of ACTIVE orders only.
 * Pending/failed orders reserve nothing — they may never activate,
 * and reserving against them would double-count on retry.
 */
export function usedCredit(orders: readonly Order[]): number {
  return orders
    .filter((o) => o.status === "active")
    .reduce((sum, o) => sum + orderFinancedTotal(o), 0);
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
