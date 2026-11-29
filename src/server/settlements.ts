import { randomUUID } from "node:crypto";
import {
  PLATFORM_FEES_ACCOUNT,
  merchantAccount,
  postLedgerEntry,
  walletAccount,
  type LedgerEntry,
} from "@/lib/ledger";
import {
  assertPayoutAmount,
  findOrderEntry,
  merchantFinance,
  pendingShareEntries,
  refundBreakdown,
  type MerchantFinance,
  type RefundBreakdown,
} from "@/lib/settlements";
import { store, type PayoutRequest, type Settlement } from "@/server/store";

/**
 * Phase 5 operations service — settlements, payouts, refunds.
 * Routes stay thin; every money movement goes through here and
 * through the ledger's idempotent posting.
 */

const nowIso = () => new Date().toISOString();

/** The merchant record owned by a merchant-role user, if any. */
export function ownMerchant(userId: string) {
  return store.listMerchants().find((m) => m.ownerUserId === userId);
}

export type SettlementErrorCode =
  | "merchant_not_found"
  | "nothing_to_settle"
  | "invalid_amount"
  | "exceeds_balance"
  | "payout_not_found"
  | "already_decided"
  | "note_required"
  | "order_not_found"
  | "order_not_active"
  | "already_refunded";

export class SettlementError extends Error {
  readonly code: SettlementErrorCode;
  constructor(code: SettlementErrorCode) {
    super(code);
    this.name = "SettlementError";
    this.code = code;
  }
}

function postToLedger(input: {
  accountId: string;
  direction: "credit" | "debit";
  amount: number;
  status: "settled" | "pending";
  refType: LedgerEntry["refType"];
  refId: string;
  idempotencyKey: string;
  memo?: string;
}): LedgerEntry {
  const { entry, created } = postLedgerEntry(store.listLedgerEntries(), {
    id: randomUUID(),
    createdAt: nowIso(),
    ...input,
  });
  if (created) store.addLedgerEntry(entry);
  return entry;
}

/* ------------------------------------------------------------------ */
/* Settlements                                                         */
/* ------------------------------------------------------------------ */

export function getMerchantFinance(merchantId: string): MerchantFinance {
  return merchantFinance(store.listLedgerEntries(), store.listOrders(), merchantId);
}

/**
 * Flip the given pending merchant-share entries to settled and group
 * them in a batch. This status transition (pending → settled, plus the
 * settlementId stamp) is the one allowed ledger mutation: the entries'
 * amounts/accounts never change — settlement does not move money, it
 * *recognises* money that was already booked as an obligation.
 */
function settleEntries(adminId: string, merchantId: string, entries: LedgerEntry[]): Settlement {
  const batch: Settlement = {
    id: randomUUID(),
    merchantId,
    entryIds: entries.map((e) => e.id),
    totalAmount: entries.reduce((sum, e) => sum + e.amount, 0),
    createdBy: adminId,
    createdAt: nowIso(),
  };
  store.saveSettlement(batch);
  const all = store.listLedgerEntries();
  for (const entry of entries) {
    store.updateLedgerEntry({ ...entry, status: "settled", settlementId: batch.id });
    // The platform fee of the same order is recognised at the same
    // moment: it flips pending → settled alongside the merchant share
    // (it is not part of the batch total, which is the merchant's money).
    const fee = findOrderEntry(all, entry.refId, "fees");
    if (fee && fee.status === "pending") {
      store.updateLedgerEntry({ ...fee, status: "settled", settlementId: batch.id });
    }
  }
  return batch;
}

/** Settle ALL pending merchant-share entries of one merchant (or an explicit subset). */
export function settleMerchant(input: { adminId: string; merchantId: string; entryIds?: string[] }): Settlement {
  const merchant = store.getMerchant(input.merchantId);
  if (!merchant) throw new SettlementError("merchant_not_found");
  let candidates = pendingShareEntries(store.listLedgerEntries(), input.merchantId);
  if (input.entryIds && input.entryIds.length > 0) {
    const wanted = new Set(input.entryIds);
    candidates = candidates.filter((e) => wanted.has(e.id));
  }
  if (candidates.length === 0) throw new SettlementError("nothing_to_settle");
  return settleEntries(input.adminId, input.merchantId, candidates);
}

/** Bulk action from the admin orders table: settle the pending shares of the selected orders, one batch per merchant. */
export function settleOrdersShares(input: { adminId: string; orderIds: string[] }): Settlement[] {
  const orderIds = new Set(input.orderIds);
  const pending = store
    .listLedgerEntries()
    .filter((e) => e.status === "pending" && e.direction === "credit" && e.refType === "order" && orderIds.has(e.refId) && e.accountId.startsWith("merchant:"));
  if (pending.length === 0) throw new SettlementError("nothing_to_settle");
  const byMerchant = new Map<string, LedgerEntry[]>();
  for (const entry of pending) {
    const merchantId = entry.accountId.slice("merchant:".length);
    byMerchant.set(merchantId, [...(byMerchant.get(merchantId) ?? []), entry]);
  }
  return [...byMerchant.entries()].map(([merchantId, entries]) => settleEntries(input.adminId, merchantId, entries));
}

/* ------------------------------------------------------------------ */
/* Payouts                                                             */
/* ------------------------------------------------------------------ */

export function requestPayout(input: { merchantId: string; amount: number }): PayoutRequest {
  const merchant = store.getMerchant(input.merchantId);
  if (!merchant) throw new SettlementError("merchant_not_found");
  const finance = getMerchantFinance(input.merchantId);
  try {
    assertPayoutAmount(input.amount, finance.availableBalance);
  } catch {
    throw new SettlementError(input.amount > finance.availableBalance ? "exceeds_balance" : "invalid_amount");
  }
  const request: PayoutRequest = {
    id: randomUUID(),
    merchantId: input.merchantId,
    amount: input.amount,
    status: "pending",
    createdAt: nowIso(),
  };
  store.savePayoutRequest(request);
  return request;
}

/**
 * Decide a payout request exactly once. Approval posts ONE settled
 * debit on the merchant account (key payout:<requestId>), which lowers
 * the derived available balance; a second decision is a 409, and the
 * ledger key makes a double posting impossible even if raced.
 */
export function decidePayout(input: { adminId: string; requestId: string; approve: boolean; note?: string }): PayoutRequest {
  const request = store.getPayoutRequest(input.requestId);
  if (!request) throw new SettlementError("payout_not_found");
  if (request.status !== "pending") throw new SettlementError("already_decided");
  if (!input.approve && !input.note?.trim()) throw new SettlementError("note_required");
  if (input.approve) {
    const finance = getMerchantFinance(request.merchantId);
    if (request.amount > finance.availableBalance) throw new SettlementError("exceeds_balance");
    postToLedger({
      accountId: merchantAccount(request.merchantId),
      direction: "debit",
      amount: request.amount,
      status: "settled",
      refType: "payout",
      refId: request.id,
      idempotencyKey: `payout:${request.id}`,
      memo: "Merchant payout",
    });
  }
  request.status = input.approve ? "approved" : "rejected";
  request.decidedBy = input.adminId;
  request.decidedAt = nowIso();
  if (input.note?.trim()) request.note = input.note.trim();
  store.savePayoutRequest(request);
  return request;
}

/* ------------------------------------------------------------------ */
/* Refunds                                                             */
/* ------------------------------------------------------------------ */

export function getRefundBreakdown(orderId: string): RefundBreakdown {
  const order = store.getOrder(orderId);
  if (!order) throw new SettlementError("order_not_found");
  return refundBreakdown(order, store.listLedgerEntries());
}

/**
 * Refund an ACTIVE order, exactly once. See lib/settlements.ts for the
 * model. Every posting key is refund:<orderId>:*, so a replay can never
 * post twice; a second attempt on the refunded order is a 409.
 */
export function refundOrder(input: { adminId: string; orderId: string }): { breakdown: RefundBreakdown } {
  const order = store.getOrder(input.orderId);
  if (!order) throw new SettlementError("order_not_found");
  if (order.status === "refunded") throw new SettlementError("already_refunded");
  if (order.status !== "active") throw new SettlementError("order_not_active");
  if (store.findLedgerByIdempotencyKey(`refund:${order.id}:wallet`)) {
    throw new SettlementError("already_refunded");
  }

  const entries = store.listLedgerEntries();
  const breakdown = refundBreakdown(order, entries);

  // 1. Customer wallet: down payment + paid installment amounts.
  //    Paid penalties are NOT refunded (see the model).
  if (breakdown.walletCredit > 0) {
    postToLedger({
      accountId: walletAccount(order.userId),
      direction: "credit",
      amount: breakdown.walletCredit,
      status: "settled",
      refType: "refund",
      refId: order.id,
      idempotencyKey: `refund:${order.id}:wallet`,
      memo: "Order refund to wallet",
    });
  }

  // 2 + 3. Merchant share and platform fee: void if still pending,
  // claw back with an offsetting settled debit if already settled.
  const share = findOrderEntry(entries, order.id, "merchant");
  if (share) {
    if (share.status === "pending") {
      store.updateLedgerEntry({ ...share, status: "refunded" });
    } else if (share.status === "settled") {
      postToLedger({
        accountId: merchantAccount(order.merchantId),
        direction: "debit",
        amount: share.amount,
        status: "settled",
        refType: "refund",
        refId: order.id,
        idempotencyKey: `refund:${order.id}:merchant-clawback`,
        memo: "Merchant share clawback (refund)",
      });
    }
  }
  const fee = findOrderEntry(entries, order.id, "fees");
  if (fee) {
    if (fee.status === "pending") {
      store.updateLedgerEntry({ ...fee, status: "refunded" });
    } else if (fee.status === "settled") {
      postToLedger({
        accountId: PLATFORM_FEES_ACCOUNT,
        direction: "debit",
        amount: fee.amount,
        status: "settled",
        refType: "refund",
        refId: order.id,
        idempotencyKey: `refund:${order.id}:fees-clawback`,
        memo: "Platform fee clawback (refund)",
      });
    }
  }

  // 4. Void the unpaid installments by moving the order out of `active`:
  // usedCredit counts active orders only, so all remaining credit is
  // released at once. The schedule itself is kept for the record.
  order.status = "refunded";
  order.updatedAt = nowIso();
  store.saveOrder(order);
  return { breakdown };
}
