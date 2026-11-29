import { PLATFORM_FEES_ACCOUNT, creditAccount, type LedgerEntry } from "@/lib/ledger";
import {
  daysUntilDue,
  deriveInstallmentState,
  installmentPenalty,
  payoffTotal,
  type InstallmentState,
  type Order,
  type OrderInstallment,
} from "@/lib/orders";
import { store, type Merchant, type Product } from "./store";

/**
 * Installments read model (Phase 4) — everything here is DERIVED at
 * read time from orders + the ledger; nothing in this module writes.
 *
 *  - An unpaid installment past its due date is "overdue" — derived
 *    lazily here, never stored (no status sweep, same lazy pattern as
 *    subscription expiry elsewhere in Elahe's work).
 *  - The accrued penalty is derived with the engine as of `asOf`;
 *    only the penalty actually PAID is ever persisted.
 *  - usedCredit (lib/orders) is the sum of unpaid installment amounts,
 *    so every payment releases credit automatically — there is no
 *    separate "release" step that could be forgotten.
 */

export interface InstallmentRow {
  order: Order;
  installment: OrderInstallment;
  product?: Product;
  merchant?: Merchant;
  state: InstallmentState;
  /** Penalty accrued as of `asOf` (0 when paid or not late). */
  penalty: number;
  /** Days until due (negative when overdue). */
  daysUntilDue: number;
}

async function toRow(order: Order, installment: OrderInstallment, asOf: Date): Promise<InstallmentRow> {
  // Product and merchant lookups are independent — fetch them together
  // (Phase 8: every sequential round trip to the DB costs real latency).
  const [product, merchant] = await Promise.all([
    store.getProduct(order.productId),
    store.getMerchant(order.merchantId),
  ]);
  return {
    order,
    installment,
    product,
    merchant,
    state: deriveInstallmentState(installment, asOf),
    penalty: installmentPenalty(installment, asOf),
    daysUntilDue: daysUntilDue(installment, asOf),
  };
}

/**
 * Every installment of the user's active and completed orders,
 * sorted by due date (paid ones keep their chronological place).
 */
export async function listInstallmentRows(userId: string, asOf: Date = new Date()): Promise<InstallmentRow[]> {
  const orders = (await store.listOrdersByUser(userId)).filter(
    (o) => o.status === "active" || o.status === "completed",
  );
  // Rows are independent of each other — build them concurrently
  // instead of one awaited round trip per installment (Phase 8).
  const pairs = orders.flatMap((order) => order.schedule.map((inst) => ({ order, inst })));
  const rows = await Promise.all(pairs.map(({ order, inst }) => toRow(order, inst, asOf)));
  return rows.sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate));
}

export interface InstallmentsSummary {
  /** The soonest unpaid installment, if any. */
  nextDue: InstallmentRow | null;
  /** Σ unpaid installment amounts (== usedCredit for active orders). */
  totalOutstanding: number;
  /** Σ unpaid amounts whose derived state is overdue. */
  overdueAmount: number;
  /** Σ penalties accrued on overdue installments as of `asOf`. */
  overduePenalty: number;
  /** Σ amounts of paid installments. */
  totalPaid: number;
}

export async function getInstallmentsSummary(userId: string, asOf: Date = new Date()): Promise<InstallmentsSummary> {
  const rows = await listInstallmentRows(userId, asOf);
  let totalOutstanding = 0;
  let overdueAmount = 0;
  let overduePenalty = 0;
  let totalPaid = 0;
  let nextDue: InstallmentRow | null = null;
  for (const row of rows) {
    if (row.state === "paid") {
      totalPaid += row.installment.amount;
      continue;
    }
    totalOutstanding += row.installment.amount;
    if (row.state === "overdue") {
      overdueAmount += row.installment.amount;
      overduePenalty += row.penalty;
    }
    if (!nextDue || row.installment.dueDate < nextDue.installment.dueDate) nextDue = row;
  }
  return { nextDue, totalOutstanding, overdueAmount, overduePenalty, totalPaid };
}

/** Early-payoff quote for one order as of `asOf` (null when nothing is owed). */
export function getPayoffQuote(order: Order, asOf: Date = new Date()): { total: number; penaltyTotal: number } | null {
  if (order.status !== "active") return null;
  const unpaid = order.schedule.filter((i) => i.status !== "paid");
  if (unpaid.length === 0) return null;
  const penaltyTotal = unpaid.reduce((sum, i) => sum + installmentPenalty(i, asOf), 0);
  return { total: payoffTotal(order, asOf), penaltyTotal };
}

/**
 * Payment history for the installments page: the user's installment
 * repayment entries (credit account — exactly one per settled
 * installment, whichever channel paid it) plus the penalty entries
 * (platform account) belonging to the user's orders, newest first.
 * Wallet debits are not repeated here — they already appear, in full,
 * on the wallet page.
 */
export async function getPaymentHistory(userId: string): Promise<LedgerEntry[]> {
  const orderIds = new Set((await store.listOrdersByUser(userId)).map((o) => o.id));
  return (await store.listLedgerEntries())
    .filter(
      (e) =>
        (e.refType === "installment" && e.accountId === creditAccount(userId)) ||
        (e.refType === "penalty" && e.accountId === PLATFORM_FEES_ACCOUNT && orderIds.has(e.refId)),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
