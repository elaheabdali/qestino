import { PLATFORM_FEES_ACCOUNT, deriveBalance, type LedgerEntry } from "@/lib/ledger";
import { commissionSplit, orderFinancedTotal } from "@/lib/orders";
import { store } from "@/server/store";

/**
 * Phase 5 — reconciliation: an on-demand checker that replays the
 * system's own posting rules (Phases 3–4) against the ledger and flags
 * every violation. It invents no new rules; each check encodes an
 * invariant the writers already claim to uphold, so a flag always
 * means "the books disagree with the code that wrote them".
 *
 * Checks:
 *  (a) topups        every verified wallet_topup intent has settled
 *                    wallet credit entries summing exactly to its amount
 *  (b) order_books   every active/completed order's activation entries
 *                    match the split: credit debit = financed total,
 *                    merchant share = price − commission, fee =
 *                    commission, share + fee = price
 *  (c) installments  every paid installment has its settled repayment
 *                    entry (and a settled penalty entry iff a penalty
 *                    was actually paid)
 *  (d) idempotency   no idempotency key appears twice in the ledger
 *  (e) balances      no money account (wallet:*, merchant:*,
 *                    platform:fees) has a negative derived settled
 *                    balance. credit:* accounts are debt trackers —
 *                    their balance is ≤ 0 by design and is bounded by
 *                    check (b), so they are excluded here on purpose.
 *  (f) orphans       every verified payment intent produced the
 *                    postings/effects its purpose requires
 */

export interface ReconFlag {
  entityType: "intent" | "order" | "installment" | "ledger" | "account";
  entityId: string;
  expected: number | string;
  actual: number | string;
  detail: string;
}

export interface ReconCheck {
  id: "topups" | "order_books" | "installments" | "idempotency" | "balances" | "orphans";
  passed: boolean;
  flagged: ReconFlag[];
}

export interface ReconReport {
  ranAt: string;
  allPassed: boolean;
  checks: ReconCheck[];
}

function byKey(entries: readonly LedgerEntry[], key: string): LedgerEntry | undefined {
  return entries.find((e) => e.idempotencyKey === key);
}

export async function runReconciliation(): Promise<ReconReport> {
  const entries = await store.listLedgerEntries();
  const intents = await store.listPaymentIntents();
  const orders = await store.listOrders();
  const checks: ReconCheck[] = [];

  /* (a) wallet top-ups ------------------------------------------------ */
  {
    const flagged: ReconFlag[] = [];
    for (const intent of intents) {
      if (intent.purpose !== "wallet_topup" || intent.status !== "verified") continue;
      const entry = byKey(entries, `topup:${intent.id}`);
      const actual = entry && entry.status === "settled" ? entry.amount : 0;
      if (actual !== intent.amount) {
        flagged.push({
          entityType: "intent",
          entityId: intent.id,
          expected: intent.amount,
          actual,
          detail: entry ? `top-up entry status is ${entry.status}, expected settled` : "settled wallet credit for this top-up is missing",
        });
      }
    }
    checks.push({ id: "topups", passed: flagged.length === 0, flagged });
  }

  /* (b) order activation books ---------------------------------------- */
  {
    const flagged: ReconFlag[] = [];
    for (const order of orders) {
      if (order.status !== "active" && order.status !== "completed") continue;
      const merchant = await store.getMerchant(order.merchantId);
      // Phase 6: replay the order's SNAPSHOT commission (taken from
      // the merchant's plan at purchase time), not the merchant's
      // current percent — a later plan change must not flag old orders.
      const { commission, merchantAmount } = commissionSplit(
        order.totalPrice,
        order.commissionPercent ?? merchant?.commissionPercent ?? 0,
      );
      const credit = byKey(entries, `order:${order.id}:credit`);
      if (!credit || credit.amount !== orderFinancedTotal(order) || credit.status !== "settled") {
        flagged.push({
          entityType: "order",
          entityId: order.id,
          expected: orderFinancedTotal(order),
          actual: credit ? credit.amount : 0,
          detail: "credit-usage entry missing, wrong amount, or not settled",
        });
      }
      const share = byKey(entries, `order:${order.id}:merchant`);
      if (!share || share.amount !== merchantAmount || (share.status !== "pending" && share.status !== "settled")) {
        flagged.push({
          entityType: "order",
          entityId: order.id,
          expected: merchantAmount,
          actual: share ? share.amount : 0,
          detail: "merchant-share entry missing, wrong amount, or in an unexpected status",
        });
      }
      const fee = byKey(entries, `order:${order.id}:fees`);
      if (commission > 0 && (!fee || fee.amount !== commission || (fee.status !== "pending" && fee.status !== "settled"))) {
        flagged.push({
          entityType: "order",
          entityId: order.id,
          expected: commission,
          actual: fee ? fee.amount : 0,
          detail: "platform-fee entry missing, wrong amount, or in an unexpected status",
        });
      }
      if (share && fee && share.amount + fee.amount !== order.totalPrice) {
        flagged.push({
          entityType: "order",
          entityId: order.id,
          expected: order.totalPrice,
          actual: share.amount + fee.amount,
          detail: "merchant share + platform fee do not sum to the order price",
        });
      }
    }
    checks.push({ id: "order_books", passed: flagged.length === 0, flagged });
  }

  /* (c) installment settlements --------------------------------------- */
  {
    const flagged: ReconFlag[] = [];
    for (const order of orders) {
      for (const inst of order.schedule) {
        if (inst.status !== "paid") continue;
        const repayment = byKey(entries, `inst:${order.id}:${inst.index}:repayment`);
        if (!repayment || repayment.amount !== inst.amount || repayment.status !== "settled") {
          flagged.push({
            entityType: "installment",
            entityId: `${order.id}#${inst.index}`,
            expected: inst.amount,
            actual: repayment ? repayment.amount : 0,
            detail: "paid installment has no matching settled repayment entry",
          });
        }
        const penalty = byKey(entries, `inst:${order.id}:${inst.index}:penalty`);
        const penaltyPaid = inst.penaltyPaid ?? 0;
        if (penaltyPaid > 0 && (!penalty || penalty.amount !== penaltyPaid || penalty.status !== "settled")) {
          flagged.push({
            entityType: "installment",
            entityId: `${order.id}#${inst.index}`,
            expected: penaltyPaid,
            actual: penalty ? penalty.amount : 0,
            detail: "paid penalty has no matching settled penalty entry",
          });
        }
        if (penaltyPaid === 0 && penalty) {
          flagged.push({
            entityType: "installment",
            entityId: `${order.id}#${inst.index}`,
            expected: 0,
            actual: penalty.amount,
            detail: "penalty entry exists for an installment that paid no penalty",
          });
        }
      }
    }
    checks.push({ id: "installments", passed: flagged.length === 0, flagged });
  }

  /* (d) duplicate idempotency keys ------------------------------------- */
  {
    const flagged: ReconFlag[] = [];
    const seen = new Map<string, number>();
    for (const entry of entries) seen.set(entry.idempotencyKey, (seen.get(entry.idempotencyKey) ?? 0) + 1);
    for (const [key, count] of seen) {
      if (count > 1) {
        flagged.push({ entityType: "ledger", entityId: key, expected: 1, actual: count, detail: "idempotency key appears more than once" });
      }
    }
    checks.push({ id: "idempotency", passed: flagged.length === 0, flagged });
  }

  /* (e) negative money-account balances -------------------------------- */
  {
    const flagged: ReconFlag[] = [];
    const accounts = new Set(entries.map((e) => e.accountId));
    for (const account of accounts) {
      if (account.startsWith("credit:")) continue; // debt tracker: ≤ 0 by design (see header)
      const balance = deriveBalance(entries, account);
      if (balance < 0) {
        flagged.push({ entityType: "account", entityId: account, expected: ">= 0", actual: balance, detail: "derived settled balance is negative" });
      }
    }
    if (!accounts.has(PLATFORM_FEES_ACCOUNT)) {
      // No fee activity yet is fine — nothing to flag.
    }
    checks.push({ id: "balances", passed: flagged.length === 0, flagged });
  }

  /* (f) orphan verified intents ---------------------------------------- */
  {
    const flagged: ReconFlag[] = [];
    for (const intent of intents) {
      if (intent.status !== "verified") continue;
      if (intent.purpose === "wallet_topup") {
        if (!byKey(entries, `topup:${intent.id}`)) {
          flagged.push({ entityType: "intent", entityId: intent.id, expected: "top-up posting", actual: "none", detail: "verified top-up intent has no ledger posting" });
        }
      } else if (intent.purpose === "order_downpayment") {
        const order = await store.getOrder(intent.refId);
        if (!order || !byKey(entries, `order:${intent.refId}:credit`)) {
          flagged.push({ entityType: "intent", entityId: intent.id, expected: "order activation postings", actual: "none", detail: "verified down-payment intent did not activate its order" });
        }
      } else if (intent.purpose === "installment_payment") {
        const order = await store.getOrder(intent.refId);
        const inst = order?.schedule.find((i) => i.index === intent.installmentIndex);
        if (!inst || inst.status !== "paid") {
          flagged.push({ entityType: "intent", entityId: intent.id, expected: "installment paid", actual: inst ? inst.status : "order missing", detail: "verified installment intent did not settle its installment" });
        }
      } else if (intent.purpose === "order_payoff") {
        const order = await store.getOrder(intent.refId);
        if (!order || order.status !== "completed") {
          flagged.push({ entityType: "intent", entityId: intent.id, expected: "order completed", actual: order ? order.status : "order missing", detail: "verified payoff intent did not complete its order" });
        }
      } else if (intent.purpose === "subscription_purchase") {
        if (!byKey(entries, `subscription:${intent.id}:charge`)) {
          flagged.push({ entityType: "intent", entityId: intent.id, expected: "subscription charge posting", actual: "none", detail: "verified subscription intent did not book its charge" });
        }
      } else if (intent.purpose === "subscription_change") {
        if (!byKey(entries, `subchange-intent:${intent.id}:charge`) && !byKey(entries, `subchange-intent:${intent.id}:external`)) {
          flagged.push({ entityType: "intent", entityId: intent.id, expected: "plan change postings", actual: "none", detail: "verified plan-change intent did not book its charge" });
        }
      }
    }
    checks.push({ id: "orphans", passed: flagged.length === 0, flagged });
  }

  return { ranAt: new Date().toISOString(), allPassed: checks.every((c) => c.passed), checks };
}
