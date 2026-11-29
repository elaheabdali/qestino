import { describe, expect, it } from "vitest";
import { commissionSplit } from "./orders";
import { daysRemaining, isSubscriptionDue, proratePlanChange, type MerchantSubscription } from "./subscriptions";

/**
 * Phase 6 pure-math tests. Period: 2026-01-01 → 2026-01-31 (30 days),
 * current plan Pro at 1,490,000 Toman unless stated otherwise.
 */
const START = "2026-01-01T00:00:00.000Z";
const END = "2026-01-31T00:00:00.000Z";
const PRO = 1_490_000;
const BUSINESS = 3_900_000;
const STARTER = 490_000;

function prorate(now: string, newPrice: number, lastPricePaid = PRO) {
  return proratePlanChange({ lastPricePaid, periodStart: START, periodEnd: END, newPrice, now: new Date(now) });
}

describe("proratePlanChange", () => {
  it("change on day 1: the whole period is unused, so the full price is credited", () => {
    const q = prorate("2026-01-01T00:00:00.000Z", BUSINESS);
    expect(q.totalDays).toBe(30);
    expect(q.remainingDays).toBe(30);
    expect(q.unusedCredit).toBe(PRO);
    expect(q.charge).toBe(BUSINESS - PRO); // 2,410,000
    expect(q.excessCredit).toBe(0);
  });

  it("mid-period upgrade: half the period unused", () => {
    const q = prorate("2026-01-16T00:00:00.000Z", BUSINESS);
    expect(q.remainingDays).toBe(15);
    expect(q.unusedCredit).toBe(745_000); // floor(1,490,000 × 15/30)
    expect(q.charge).toBe(3_155_000);
    expect(q.excessCredit).toBe(0);
  });

  it("mid-period downgrade: unused credit above the new price comes back as excess", () => {
    const q = prorate("2026-01-16T00:00:00.000Z", STARTER);
    expect(q.unusedCredit).toBe(745_000);
    expect(q.charge).toBe(0);
    expect(q.excessCredit).toBe(255_000); // 745,000 − 490,000
  });

  it("change on the last day: exactly one day of credit remains", () => {
    const q = prorate("2026-01-30T00:00:00.000Z", STARTER);
    expect(q.remainingDays).toBe(1);
    expect(q.unusedCredit).toBe(49_666); // floor(1,490,000 / 30)
    expect(q.charge).toBe(STARTER - 49_666);
    expect(q.excessCredit).toBe(0);
  });

  it("floors the unused credit to integer Toman", () => {
    const q = prorate("2026-01-21T00:00:00.000Z", BUSINESS, 1_000_001);
    expect(q.remainingDays).toBe(10);
    expect(q.unusedCredit).toBe(333_333); // floor(1,000,001 × 10/30)
  });

  it("after the period ends there is no unused credit left", () => {
    const q = prorate("2026-02-05T00:00:00.000Z", STARTER);
    expect(q.remainingDays).toBe(0);
    expect(q.unusedCredit).toBe(0);
    expect(q.charge).toBe(STARTER);
  });
});

describe("subscription time helpers", () => {
  const sub = (patch: Partial<MerchantSubscription> = {}): MerchantSubscription => ({
    id: "s1",
    merchantId: "m_x",
    planId: "plan_pro",
    status: "active",
    periodStart: START,
    periodEnd: END,
    autoRenew: true,
    lastPricePaid: PRO,
    ...patch,
  });

  it("is due exactly at periodEnd (half-open period) and not before", () => {
    expect(isSubscriptionDue(sub(), new Date("2026-01-30T23:59:59.000Z"))).toBe(false);
    expect(isSubscriptionDue(sub(), new Date(END))).toBe(true);
    expect(isSubscriptionDue(sub({ status: "expired" }), new Date("2026-02-10T00:00:00.000Z"))).toBe(false);
  });

  it("daysRemaining counts whole days left and never goes negative", () => {
    expect(daysRemaining(sub(), new Date("2026-01-16T00:00:00.000Z"))).toBe(15);
    expect(daysRemaining(sub(), new Date("2026-02-10T00:00:00.000Z"))).toBe(0);
  });
});

describe("fractional commission (Business plan 2.5%)", () => {
  it("rounds the commission to the nearest Toman and the split sums back exactly", () => {
    const { commission, merchantAmount } = commissionSplit(1_000_001, 2.5);
    expect(commission).toBe(25_000); // round(25,000.025)
    expect(merchantAmount).toBe(975_001);
    expect(commission + merchantAmount).toBe(1_000_001);
    expect(commissionSplit(3_850_000, 2.5)).toEqual({ commission: 96_250, merchantAmount: 3_753_750 });
  });
});
