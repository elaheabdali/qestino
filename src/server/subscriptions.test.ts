import { beforeAll, describe, expect, it } from "vitest";
import type { CreditApplication } from "@/lib/credit";
import { merchantAccount, postLedgerEntry } from "@/lib/ledger";
import type { MerchantSubscription } from "@/lib/subscriptions";
import { MockProvider, setPaymentProvider } from "./payments/index";
import { createBnplOrder, handlePaymentCallback, initiateWalletTopUp, type CreateOrderResult } from "./payments/service";
import { store } from "./store";
import {
  changePlanFromBalance,
  evaluateSubscription,
  getEffectiveCommissionPercent,
  purchaseSubscriptionFromBalance,
  SubscriptionError,
} from "./subscriptions";

/**
 * Phase 6 subscription service scenario. Runs against the shared
 * in-memory store, in declaration order: seeded subscriptions →
 * lazy expiry → balance purchase → auto-renew success → auto-renew
 * with insufficient balance → pro-rated changes → checkout gate →
 * commission snapshot on new orders only.
 */

const NOW = new Date();
const DAY = 24 * 60 * 60 * 1000;
const CALLBACK = "http://localhost/api/payments/callback";
const iso = (d: Date) => d.toISOString();
const mock = new MockProvider();

async function post(input: Parameters<typeof postLedgerEntry>[1]) {
  const { entry, created } = postLedgerEntry(await store.listLedgerEntries(), input);
  if (created) await store.addLedgerEntry(entry);
  return entry;
}

async function seedBalance(merchantId: string, amount: number, tag: string) {
  await post({
    id: `seed-entry:${merchantId}:${tag}`,
    createdAt: iso(NOW),
    accountId: merchantAccount(merchantId),
    direction: "credit",
    amount,
    refType: "order",
    refId: `seed:${tag}`,
    idempotencyKey: `seed:${merchantId}:${tag}`,
    status: "settled",
  });
}

async function patchSub(merchantId: string, patch: Partial<MerchantSubscription>) {
  const sub = await store.getSubscription(merchantId);
  if (!sub) throw new Error("expected a seeded subscription");
  const next = { ...sub, ...patch };
  await store.saveSubscription(next);
  return next;
}

function mustOrder(result: CreateOrderResult) {
  if (result.kind !== "active") throw new Error(`expected an active order, got ${result.kind}`);
  return result.order;
}

beforeAll(() => {
  setPaymentProvider(mock);
});

describe("seeded subscriptions", () => {
  it("all merchants start active; DigiTech is on Pro (4%), the others on Starter (6%)", async () => {
    expect((await store.getSubscription("m_digitech"))?.planId).toBe("plan_pro");
    expect(await getEffectiveCommissionPercent("m_digitech")).toBe(4);
    expect(await getEffectiveCommissionPercent("m_homeplus")).toBe(6);
    expect(await getEffectiveCommissionPercent("m_modino")).toBe(6);
  });
});

describe("lazy expiry without auto-renew", () => {
  it("expires once at the first read after periodEnd and notifies once", async () => {
    await patchSub("m_modino", {
      autoRenew: false,
      periodStart: iso(new Date(NOW.getTime() - 31 * DAY)),
      periodEnd: iso(new Date(NOW.getTime() - DAY)),
    });
    const evaluated = await evaluateSubscription("m_modino", NOW);
    expect(evaluated?.status).toBe("expired");
    expect((await store.listNotifications("u_merchant3")).filter((n) => n.kind === "subscription_expired")).toHaveLength(1);
    await evaluateSubscription("m_modino", NOW);
    expect((await store.listNotifications("u_merchant3")).filter((n) => n.kind === "subscription_expired")).toHaveLength(1);
  });
});

describe("purchase from balance", () => {
  it("activates a new period and posts one settled debit", async () => {
    await seedBalance("m_modino", 2_000_000, "purchase");
    const sub = await purchaseSubscriptionFromBalance({ merchantId: "m_modino", planId: "plan_pro", now: NOW });
    expect(sub.status).toBe("active");
    expect(sub.planId).toBe("plan_pro");
    expect(new Date(sub.periodEnd).getTime() - NOW.getTime()).toBe(30 * DAY);
    const entries = (await store.listLedgerEntries(merchantAccount("m_modino"))).filter((e) => e.refType === "subscription");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ direction: "debit", amount: 1_490_000, status: "settled" });
    await expect(purchaseSubscriptionFromBalance({ merchantId: "m_modino", planId: "plan_starter", now: NOW })).rejects.toThrow(SubscriptionError);
  });

  it("refuses when the settled balance cannot cover the price", async () => {
    await patchSub("m_modino", { status: "expired" });
    await expect(purchaseSubscriptionFromBalance({ merchantId: "m_modino", planId: "plan_business", now: NOW })).rejects.toThrowError(
      expect.objectContaining({ code: "insufficient_balance" }),
    );
  });
});

describe("auto-renew", () => {
  it("charges the balance, extends from now, and notifies — exactly once", async () => {
    await seedBalance("m_homeplus", 1_000_000, "renew");
    await patchSub("m_homeplus", {
      autoRenew: true,
      lastPricePaid: 490_000,
      periodStart: iso(new Date(NOW.getTime() - 35 * DAY)),
      periodEnd: iso(new Date(NOW.getTime() - 5 * DAY)),
    });
    const renewed = await evaluateSubscription("m_homeplus", NOW);
    expect(renewed?.status).toBe("active");
    expect(new Date(renewed!.periodEnd).getTime()).toBe(NOW.getTime() + 30 * DAY);
    expect((await store.listNotifications("u_merchant2")).filter((n) => n.kind === "subscription_renewed")).toHaveLength(1);
    const balanceAfter = (await store.listLedgerEntries(merchantAccount("m_homeplus")))
      .filter((e) => e.status === "settled")
      .reduce((s, e) => s + (e.direction === "credit" ? e.amount : -e.amount), 0);
    expect(balanceAfter).toBe(510_000); // 1,000,000 − 490,000
    await evaluateSubscription("m_homeplus", NOW); // not due → no second charge
    expect((await store.listLedgerEntries(merchantAccount("m_homeplus"))).filter((e) => e.refType === "subscription")).toHaveLength(1);
  });

  it("expires instead when the balance cannot cover the renewal", async () => {
    // Balance is 510,000; drain 100,000 so it falls below the 490,000 price.
    await post({
      id: "drain-entry:m_homeplus:1",
      createdAt: iso(NOW),
      accountId: merchantAccount("m_homeplus"),
      direction: "debit",
      amount: 100_000,
      refType: "payout",
      refId: "drain",
      idempotencyKey: "drain:m_homeplus:1",
      status: "settled",
    });
    await patchSub("m_homeplus", {
      periodStart: iso(new Date(NOW.getTime() - 31 * DAY)),
      periodEnd: iso(new Date(NOW.getTime() - DAY)),
    });
    const evaluated = await evaluateSubscription("m_homeplus", NOW);
    expect(evaluated?.status).toBe("expired");
    expect((await store.listNotifications("u_merchant2")).filter((n) => n.kind === "subscription_expired")).toHaveLength(1);
  });
});

describe("pro-rated plan change from balance", () => {
  beforeAll(async () => {
    // DigiTech: Pro, exactly mid-period (15 of 30 days left), 5M balance.
    await patchSub("m_digitech", {
      planId: "plan_pro",
      status: "active",
      autoRenew: false,
      lastPricePaid: 1_490_000,
      periodStart: iso(new Date(NOW.getTime() - 15 * DAY)),
      periodEnd: iso(new Date(NOW.getTime() + 15 * DAY)),
    });
    await seedBalance("m_digitech", 5_000_000, "change");
  });

  it("upgrade charges newPrice − unusedCredit and keeps periodEnd unchanged", async () => {
    const before = (await store.getSubscription("m_digitech"))!;
    const { subscription, quote } = await changePlanFromBalance({ merchantId: "m_digitech", planId: "plan_business", now: NOW });
    expect(quote.unusedCredit).toBe(745_000);
    expect(quote.charge).toBe(3_155_000);
    expect(subscription.planId).toBe("plan_business");
    expect(subscription.periodEnd).toBe(before.periodEnd);
    expect(subscription.lastPricePaid).toBe(3_900_000);
    expect(await getEffectiveCommissionPercent("m_digitech")).toBe(2.5);
  });

  it("downgrade posts the excess back as a settled subscription_credit", async () => {
    const { subscription, quote } = await changePlanFromBalance({ merchantId: "m_digitech", planId: "plan_starter", now: NOW });
    expect(quote.unusedCredit).toBe(1_950_000); // floor(3,900,000 × 15/30)
    expect(quote.charge).toBe(0);
    expect(quote.excessCredit).toBe(1_460_000);
    expect(subscription.planId).toBe("plan_starter");
    const credits = (await store.listLedgerEntries(merchantAccount("m_digitech"))).filter((e) => e.refType === "subscription_credit");
    expect(credits).toHaveLength(1);
    expect(credits[0].amount).toBe(1_460_000);
    expect(await getEffectiveCommissionPercent("m_digitech")).toBe(6);
  });
});

describe("checkout gate + commission snapshot", () => {
  beforeAll(async () => {
    const app: CreditApplication = {
      id: "app_p6",
      userId: "u_customer",
      phone: "09120000001",
      status: "approved",
      currentStep: 3,
      fullName: "Phase Six Tester",
      nationalId: "1234567891",
      birthDate: "1991-03-21",
      jobType: "employee",
      employer: "Test Co",
      monthlyIncome: 20_000_000,
      workExperienceYears: 5,
      requestedAmount: 100_000_000,
      documents: [],
      adminDecision: { creditLimit: 100_000_000, decidedBy: "u_admin", decidedAt: iso(NOW) },
      createdAt: iso(NOW),
      updatedAt: iso(NOW),
      submittedAt: iso(NOW),
    };
    await store.saveCreditApplication(app);
    await store.setUserCreditLimit("u_customer", 100_000_000);
  });

  it("blocks checkout for an expired merchant", async () => {
    // HomePlus expired in the auto-renew scenario above.
    await expect(
      createBnplOrder({ userId: "u_customer", productId: "p_washer", months: 6, downPaymentPercent: 25, payMethod: "wallet", locale: "fa", callbackUrl: CALLBACK }),
    ).rejects.toMatchObject({ code: "merchant_inactive" });
  });

  it("snapshots the plan commission at purchase; a later plan change does not rewrite it", async () => {
    const { intent } = await initiateWalletTopUp({ userId: "u_customer", amount: 10_000_000, locale: "fa", callbackUrl: CALLBACK });
    mock.setOutcome(intent.authority, "success");
    await handlePaymentCallback(intent.authority, "OK");

    // DigiTech is on Starter (6%) after the downgrade above.
    const a = mustOrder(
      await createBnplOrder({ userId: "u_customer", productId: "p_headphones", months: 6, downPaymentPercent: 25, payMethod: "wallet", locale: "fa", callbackUrl: CALLBACK }),
    );
    expect(a.commissionPercent).toBe(6);
    const feeOf = async (orderId: string) =>
      (await store.listLedgerEntries("platform:fees")).find((e) => e.idempotencyKey === `order:${orderId}:fees`)?.amount;
    expect(await feeOf(a.id)).toBe(288_000); // 6% of 4,800,000

    await changePlanFromBalance({ merchantId: "m_digitech", planId: "plan_pro", now: NOW });
    const b = mustOrder(
      await createBnplOrder({ userId: "u_customer", productId: "p_watch", months: 6, downPaymentPercent: 25, payMethod: "wallet", locale: "fa", callbackUrl: CALLBACK }),
    );
    expect(b.commissionPercent).toBe(4);
    expect(await feeOf(b.id)).toBe(388_000); // 4% of 9,700,000
    expect(await feeOf(a.id)).toBe(288_000); // order A untouched
  });
});
