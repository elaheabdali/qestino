import { randomUUID } from "node:crypto";
import { formatDueDate } from "@/lib/installments";
import { merchantAccount, postLedgerEntry, type LedgerEntry } from "@/lib/ledger";
import {
  SUBSCRIPTION_PERIOD_DAYS,
  addDays,
  isSubscriptionDue,
  proratePlanChange,
  type MerchantSubscription,
  type ProrateResult,
  type SubscriptionPlan,
} from "@/lib/subscriptions";
import { notifySubscriptionExpired, notifySubscriptionRenewed } from "@/server/notifications";
import { getMerchantFinance } from "@/server/settlements";
import { store, type PaymentIntent } from "@/server/store";

/**
 * Phase 6 — merchant subscription service.
 *
 * Expiry is LAZY: evaluateSubscription() is the single place a stored
 * status ever changes after purchase, and it runs on merchant panel
 * reads, on the admin plans list, and inside BNPL checkout (so an
 * expired merchant can never sell on credit, even if nobody opened
 * their panel). Auto-renew charges the merchant's DERIVED settled
 * balance (Phase 5) — never a stored number.
 *
 * Money movements (all settled, all idempotency-keyed):
 *  - balance purchase:  debit  subscription:<subId>:charge
 *  - gateway purchase:  debit  subscription:<intentId>:charge
 *                       credit subscription:<intentId>:external
 *    (a net-zero pair: the charge is real, the offsetting credit is
 *    the external card payment — the merchant account is a record of
 *    the subscription's cost, not the source of the gateway money)
 *  - auto-renew:        debit  subscription:<subId>:renew:<oldPeriodEnd>
 *  - plan change:       debit  subchange:<changeId>:charge        (if charge > 0)
 *                       credit subchange:<changeId>:credit        (if excess > 0, refType subscription_credit)
 */

export type SubscriptionErrorCode =
  | "merchant_not_found"
  | "plan_not_found"
  | "plan_inactive"
  | "already_active"
  | "no_subscription"
  | "subscription_inactive"
  | "same_plan"
  | "insufficient_balance";

export class SubscriptionError extends Error {
  readonly code: SubscriptionErrorCode;
  constructor(code: SubscriptionErrorCode) {
    super(code);
    this.name = "SubscriptionError";
    this.code = code;
  }
}

const nowIso = () => new Date().toISOString();

async function postToLedger(input: {
  accountId: string;
  direction: "credit" | "debit";
  amount: number;
  status: "settled" | "pending";
  refType: LedgerEntry["refType"];
  refId: string;
  idempotencyKey: string;
  memo?: string;
}): Promise<LedgerEntry> {
  const { entry, created } = postLedgerEntry(await store.listLedgerEntries(), {
    id: randomUUID(),
    createdAt: nowIso(),
    ...input,
  });
  if (created) await store.addLedgerEntry(entry);
  return entry;
}

async function requireMerchant(merchantId: string) {
  const merchant = await store.getMerchant(merchantId);
  if (!merchant) throw new SubscriptionError("merchant_not_found");
  return merchant;
}

async function requirePlan(planId: string, mustBeActive: boolean): Promise<SubscriptionPlan> {
  const plan = await store.getPlan(planId);
  if (!plan) throw new SubscriptionError("plan_not_found");
  if (mustBeActive && !plan.active) throw new SubscriptionError("plan_inactive");
  return plan;
}

/** The merchant's settled, spendable balance (Phase 5 derived finance). */
export async function getAvailableBalance(merchantId: string): Promise<number> {
  return (await getMerchantFinance(merchantId)).availableBalance;
}

/**
 * The commission a merchant pays on a NEW order right now: the active
 * subscription plan's percent, or — for a merchant with no active
 * subscription record — the merchant record's legacy percent.
 * Orders snapshot this value at purchase time (see createBnplOrder).
 */
export async function getEffectiveCommissionPercent(merchantId: string): Promise<number> {
  const merchant = await store.getMerchant(merchantId);
  const sub = await store.getSubscription(merchantId);
  if (sub && sub.status === "active") {
    const plan = await store.getPlan(sub.planId);
    if (plan) return plan.commissionPercent;
  }
  return merchant?.commissionPercent ?? 0;
}

/* ------------------------------------------------------------------ */
/* Lazy evaluation: expiry + auto-renew                                */
/* ------------------------------------------------------------------ */

/**
 * Evaluate a merchant's subscription at `now`:
 *  - not due → returned unchanged
 *  - due + autoRenew + balance covers the plan price → charge the
 *    balance (keyed by the old period end, so a replayed evaluation
 *    can never charge twice), extend the period from
 *    max(oldEnd, now) by 30 days, notify the merchant
 *  - due otherwise → status flips to expired, notify the merchant
 */
export async function evaluateSubscription(merchantId: string, now: Date = new Date()): Promise<MerchantSubscription | undefined> {
  const sub = await store.getSubscription(merchantId);
  if (!sub || sub.status !== "active" || !isSubscriptionDue(sub, now)) return sub;

  const merchant = await store.getMerchant(merchantId);
  const plan = await store.getPlan(sub.planId);
  if (merchant && plan && sub.autoRenew && (await getAvailableBalance(merchantId)) >= plan.price) {
    await postToLedger({
      accountId: merchantAccount(merchantId),
      direction: "debit",
      amount: plan.price,
      status: "settled",
      refType: "subscription",
      refId: sub.id,
      idempotencyKey: `subscription:${sub.id}:renew:${sub.periodEnd}`,
      memo: "Subscription auto-renewal",
    });
    const start = new Date(Math.max(new Date(sub.periodEnd).getTime(), now.getTime()));
    sub.periodStart = start.toISOString();
    sub.periodEnd = addDays(start, SUBSCRIPTION_PERIOD_DAYS).toISOString();
    sub.lastPricePaid = plan.price;
    await store.saveSubscription(sub);
    await notifySubscriptionRenewed(
      merchant.ownerUserId,
      merchantId,
      plan.nameFa,
      plan.nameEn,
      plan.price,
      formatDueDate(new Date(sub.periodEnd), "fa"),
      formatDueDate(new Date(sub.periodEnd), "en"),
    );
    return sub;
  }

  sub.status = "expired";
  await store.saveSubscription(sub);
  if (merchant && plan) {
    await notifySubscriptionExpired(merchant.ownerUserId, merchantId, plan.nameFa, plan.nameEn);
  }
  return sub;
}

/* ------------------------------------------------------------------ */
/* Purchase (start / restart)                                          */
/* ------------------------------------------------------------------ */

async function startSubscription(merchantId: string, plan: SubscriptionPlan, now: Date, autoRenew: boolean): Promise<MerchantSubscription> {
  const sub: MerchantSubscription = {
    id: randomUUID(),
    merchantId,
    planId: plan.id,
    status: "active",
    periodStart: now.toISOString(),
    periodEnd: addDays(now, SUBSCRIPTION_PERIOD_DAYS).toISOString(),
    autoRenew,
    lastPricePaid: plan.price,
  };
  await store.saveSubscription(sub);
  return sub;
}

/** Guard shared by both purchase paths: an active subscription must be CHANGED, not re-purchased. */
export async function assertPurchasable(merchantId: string, now: Date): Promise<MerchantSubscription | undefined> {
  const sub = await evaluateSubscription(merchantId, now);
  if (sub && sub.status === "active") throw new SubscriptionError("already_active");
  return sub;
}

export async function purchaseSubscriptionFromBalance(input: {
  merchantId: string;
  planId: string;
  now?: Date;
}): Promise<MerchantSubscription> {
  await requireMerchant(input.merchantId);
  const plan = await requirePlan(input.planId, true);
  const now = input.now ?? new Date();
  const previous = await assertPurchasable(input.merchantId, now);
  if ((await getAvailableBalance(input.merchantId)) < plan.price) throw new SubscriptionError("insufficient_balance");
  const sub = await startSubscription(input.merchantId, plan, now, previous?.autoRenew ?? true);
  await postToLedger({
    accountId: merchantAccount(input.merchantId),
    direction: "debit",
    amount: plan.price,
    status: "settled",
    refType: "subscription",
    refId: sub.id,
    idempotencyKey: `subscription:${sub.id}:charge`,
    memo: "Subscription purchase from balance",
  });
  return sub;
}

/**
 * Apply a verified gateway subscription purchase (called from the
 * payment callback). Idempotent: the intent id is stamped on the
 * subscription and the ledger keys are intent-derived, so a replayed
 * callback changes nothing.
 */
export async function applySubscriptionPurchaseFromIntent(intent: PaymentIntent, now: Date = new Date()): Promise<MerchantSubscription> {
  await requireMerchant(intent.refId);
  const plan = await requirePlan(intent.planId ?? "", false);
  const existing = await store.getSubscription(intent.refId);
  if (existing && existing.lastIntentId === intent.id) return existing;
  const sub = await startSubscription(intent.refId, plan, now, existing?.autoRenew ?? true);
  sub.lastIntentId = intent.id;
  await store.saveSubscription(sub);
  await postToLedger({
    accountId: merchantAccount(intent.refId),
    direction: "debit",
    amount: plan.price,
    status: "settled",
    refType: "subscription",
    refId: sub.id,
    idempotencyKey: `subscription:${intent.id}:charge`,
    memo: "Subscription charge (gateway purchase)",
  });
  await postToLedger({
    accountId: merchantAccount(intent.refId),
    direction: "credit",
    amount: plan.price,
    status: "settled",
    refType: "subscription",
    refId: sub.id,
    idempotencyKey: `subscription:${intent.id}:external`,
    memo: "Subscription paid via gateway (external payment)",
  });
  return sub;
}

/* ------------------------------------------------------------------ */
/* Plan change with pro-rating                                         */
/* ------------------------------------------------------------------ */

export interface PlanChangeQuote extends ProrateResult {
  plan: SubscriptionPlan;
  action: "current" | "change" | "purchase";
  /** What the merchant pays if they confirm right now (0 for a pure downgrade credit). */
  charge: number;
}

/** Preview for every plan, exactly as a confirmed change would be priced at `now`. */
export function previewPlanChange(sub: MerchantSubscription, plan: SubscriptionPlan, now: Date): PlanChangeQuote {
  if (sub.planId === plan.id) {
    return { plan, action: "current", unusedCredit: 0, charge: 0, excessCredit: 0, remainingDays: 0, totalDays: SUBSCRIPTION_PERIOD_DAYS };
  }
  const quote = proratePlanChange({
    lastPricePaid: sub.lastPricePaid,
    periodStart: sub.periodStart,
    periodEnd: sub.periodEnd,
    newPrice: plan.price,
    now,
  });
  return { plan, action: "change", ...quote };
}

async function applyPlanChange(
  sub: MerchantSubscription,
  plan: SubscriptionPlan,
  quote: ProrateResult,
  postings: { chargeKey?: string; creditKey?: string },
): Promise<MerchantSubscription> {
  if (quote.charge > 0 && postings.chargeKey) {
    await postToLedger({
      accountId: merchantAccount(sub.merchantId),
      direction: "debit",
      amount: quote.charge,
      status: "settled",
      refType: "subscription",
      refId: sub.id,
      idempotencyKey: postings.chargeKey,
      memo: "Plan change charge (pro-rated)",
    });
  }
  if (quote.excessCredit > 0 && postings.creditKey) {
    await postToLedger({
      accountId: merchantAccount(sub.merchantId),
      direction: "credit",
      amount: quote.excessCredit,
      status: "settled",
      refType: "subscription_credit",
      refId: sub.id,
      idempotencyKey: postings.creditKey,
      memo: "Plan change unused-period credit",
    });
  }
  sub.planId = plan.id;
  // The new plan's full price becomes the pro-rating basis for the
  // REST of the unchanged period: the merchant has now paid (in cash
  // and consumed credit) exactly the new price for this period.
  sub.lastPricePaid = plan.price;
  await store.saveSubscription(sub);
  return sub;
}

export async function changePlanFromBalance(input: {
  merchantId: string;
  planId: string;
  now?: Date;
}): Promise<{ subscription: MerchantSubscription; quote: ProrateResult }> {
  await requireMerchant(input.merchantId);
  const plan = await requirePlan(input.planId, true);
  const now = input.now ?? new Date();
  const sub = await evaluateSubscription(input.merchantId, now);
  if (!sub) throw new SubscriptionError("no_subscription");
  if (sub.status !== "active") throw new SubscriptionError("subscription_inactive");
  if (sub.planId === plan.id) throw new SubscriptionError("same_plan");
  const quote = previewPlanChange(sub, plan, now);
  if (quote.charge > (await getAvailableBalance(input.merchantId))) throw new SubscriptionError("insufficient_balance");
  const changeId = randomUUID();
  await applyPlanChange(sub, plan, quote, {
    chargeKey: `subchange:${changeId}:charge`,
    creditKey: `subchange:${changeId}:credit`,
  });
  return { subscription: sub, quote };
}

/**
 * Apply a verified gateway plan change. The quote applied is the one
 * captured on the intent at initiation — never recomputed at callback
 * time, so the merchant pays exactly what the confirmation screen
 * showed even if the callback lands a day later.
 */
export async function applySubscriptionChangeFromIntent(intent: PaymentIntent, now: Date = new Date()): Promise<MerchantSubscription> {
  await requireMerchant(intent.refId);
  const plan = await requirePlan(intent.planId ?? "", false);
  const sub = await store.getSubscription(intent.refId);
  if (!sub) throw new SubscriptionError("no_subscription");
  if (sub.lastIntentId === intent.id) return sub;
  // Money fields come from the intent's captured quote; the day counts
  // are informational and recomputed for the record.
  const quote: ProrateResult = intent.changeQuote
    ? { ...previewPlanChange(sub, plan, now), ...intent.changeQuote }
    : previewPlanChange(sub, plan, now);
  const updated = await applyPlanChange(sub, plan, quote, {
    chargeKey: `subchange-intent:${intent.id}:charge`,
    creditKey: `subchange-intent:${intent.id}:credit`,
  });
  if (quote.charge > 0) {
    // The charge arrived as external gateway money: book the offsetting
    // credit so the pair nets to zero on the merchant account, exactly
    // like a gateway purchase.
    await postToLedger({
      accountId: merchantAccount(intent.refId),
      direction: "credit",
      amount: quote.charge,
      status: "settled",
      refType: "subscription",
      refId: sub.id,
      idempotencyKey: `subchange-intent:${intent.id}:external`,
      memo: "Plan change charge paid via gateway (external payment)",
    });
  }
  updated.lastIntentId = intent.id;
  await store.saveSubscription(updated);
  return updated;
}

/** A zero-charge change needs no gateway trip: apply it immediately (gateway method, charge 0). */
export async function applyZeroChargeChange(input: { merchantId: string; planId: string; now?: Date }): Promise<{ subscription: MerchantSubscription; quote: ProrateResult }> {
  await requireMerchant(input.merchantId);
  const plan = await requirePlan(input.planId, true);
  const now = input.now ?? new Date();
  const sub = await evaluateSubscription(input.merchantId, now);
  if (!sub) throw new SubscriptionError("no_subscription");
  if (sub.status !== "active") throw new SubscriptionError("subscription_inactive");
  if (sub.planId === plan.id) throw new SubscriptionError("same_plan");
  const quote = previewPlanChange(sub, plan, now);
  if (quote.charge > 0) throw new SubscriptionError("insufficient_balance"); // caller must use an actual payment path
  const changeId = randomUUID();
  await applyPlanChange(sub, plan, quote, { creditKey: `subchange:${changeId}:credit` });
  return { subscription: sub, quote };
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function setAutoRenew(merchantId: string, autoRenew: boolean): Promise<MerchantSubscription> {
  const sub = await store.getSubscription(merchantId);
  if (!sub) throw new SubscriptionError("no_subscription");
  sub.autoRenew = autoRenew;
  await store.saveSubscription(sub);
  return sub;
}

/** Subscription-related ledger history for the merchant panel (newest first). */
export async function subscriptionHistory(merchantId: string): Promise<LedgerEntry[]> {
  return (await store.listLedgerEntries(merchantAccount(merchantId)))
    .filter((e) => e.refType === "subscription" || e.refType === "subscription_credit");
}

export interface SubscriptionOverview {
  subscription?: MerchantSubscription;
  plans: SubscriptionPlan[];
  previews: PlanChangeQuote[];
  history: LedgerEntry[];
  availableBalance: number;
}

/** Everything the merchant subscription page needs, evaluated lazily at `now`. */
export async function getSubscriptionOverview(merchantId: string, now: Date = new Date()): Promise<SubscriptionOverview> {
  await requireMerchant(merchantId);
  const subscription = await evaluateSubscription(merchantId, now);
  const plans = await store.listPlans();
  const previews = plans
    .filter((p) => p.active)
    .map((plan) => {
      if (!subscription || subscription.status !== "active") {
        return {
          plan,
          action: "purchase" as const,
          unusedCredit: 0,
          charge: plan.price,
          excessCredit: 0,
          remainingDays: 0,
          totalDays: SUBSCRIPTION_PERIOD_DAYS,
        };
      }
      return previewPlanChange(subscription, plan, now);
    });
  return {
    subscription,
    plans,
    previews,
    history: await subscriptionHistory(merchantId),
    availableBalance: await getAvailableBalance(merchantId),
  };
}
