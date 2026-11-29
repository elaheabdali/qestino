import { assertMoney } from "./money";

/**
 * Phase 6 — merchant subscription domain. Pure functions, unit-tested;
 * every time-dependent function takes an explicit `now`/`asOf` so the
 * lazy-expiry and pro-rating behaviour is deterministic under test.
 *
 * Model:
 *  - A plan is a monthly price + the commission percent a merchant on
 *    that plan pays on FUTURE orders. The commission is snapshotted
 *    onto each order at purchase time (see lib/orders + Phase 6 notes
 *    in the README), so a plan change never rewrites an existing
 *    order's books.
 *  - A subscription period is the half-open interval
 *    [periodStart, periodEnd): at `periodEnd` the period is over.
 *    PERIOD_DAYS is 30 for every plan.
 *  - Expiry is LAZY (the pattern used for installment overdue state in
 *    Phase 4): nothing sweeps subscriptions at midnight. The stored
 *    status only changes when someone reads the subscription through
 *    the service's evaluateSubscription(), which either auto-renews
 *    (charging the merchant's derived settled balance) or flips the
 *    status to `expired`.
 *
 * All money is integer Toman (see money.ts).
 */

export interface SubscriptionPlan {
  id: string;
  nameFa: string;
  nameEn: string;
  /** Monthly price, integer Toman. */
  price: number;
  /** Commission percent charged on future orders; may be fractional (e.g. 2.5). */
  commissionPercent: number;
  active: boolean;
}

export type MerchantSubscriptionStatus = "active" | "expired" | "cancelled";

export interface MerchantSubscription {
  id: string;
  merchantId: string;
  planId: string;
  status: MerchantSubscriptionStatus;
  periodStart: string; // ISO timestamp
  periodEnd: string; // ISO timestamp
  autoRenew: boolean;
  /** Full price of the current plan as last charged/credited, integer Toman — the pro-rating basis. */
  lastPricePaid: number;
  /** Payment intent that created/last changed this subscription via the gateway (idempotency guard). */
  lastIntentId?: string;
}

export const SUBSCRIPTION_PERIOD_DAYS = 30;

const DAY_MS = 86_400_000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Whole UTC calendar days from `from` to `to` (negative when `to` is earlier). */
export function wholeDaysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.floor((b - a) / DAY_MS);
}

/**
 * Is an active subscription due for evaluation at `now`?
 * The period is [periodStart, periodEnd), so reaching periodEnd means due.
 */
export function isSubscriptionDue(sub: Pick<MerchantSubscription, "status" | "periodEnd">, now: Date): boolean {
  return sub.status === "active" && now.getTime() >= new Date(sub.periodEnd).getTime();
}

/** Whole days left in the current period at `now` (0 when the period is over). */
export function daysRemaining(sub: Pick<MerchantSubscription, "periodEnd">, now: Date): number {
  const ms = new Date(sub.periodEnd).getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / DAY_MS);
}

export interface ProrateResult {
  /** Credit for the unused part of the current period, integer Toman (floored). */
  unusedCredit: number;
  /** What the merchant must still pay for the new plan, integer Toman. */
  charge: number;
  /** When the unused credit exceeds the new price: credited back to the merchant, integer Toman. */
  excessCredit: number;
  remainingDays: number;
  totalDays: number;
}

/**
 * Pro-rating for a mid-period plan change:
 *
 *   unusedCredit = floor(lastPricePaid × remainingDays / totalDays)
 *   charge       = max(0, newPrice − unusedCredit)
 *   excessCredit = max(0, unusedCredit − newPrice)
 *
 * Day granularity is whole UTC calendar days — the same convention as
 * the installment engine's penalty math. The period itself does NOT
 * move: a plan change swaps the plan inside the current period, so
 * periodEnd is unchanged (the service enforces that).
 */
export function proratePlanChange(input: {
  lastPricePaid: number;
  periodStart: string;
  periodEnd: string;
  newPrice: number;
  now: Date;
}): ProrateResult {
  assertMoney(input.lastPricePaid, "lastPricePaid");
  assertMoney(input.newPrice, "newPrice");
  const start = new Date(input.periodStart);
  const end = new Date(input.periodEnd);
  const totalDays = Math.max(1, wholeDaysBetween(start, end));
  const remainingDays = Math.min(totalDays, Math.max(0, wholeDaysBetween(input.now, end)));
  const unusedCredit = Math.floor((input.lastPricePaid * remainingDays) / totalDays);
  return {
    unusedCredit,
    charge: Math.max(0, input.newPrice - unusedCredit),
    excessCredit: Math.max(0, unusedCredit - input.newPrice),
    remainingDays,
    totalDays,
  };
}
