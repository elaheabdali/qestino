import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { latePenalty } from "@/lib/installments";
import { PLATFORM_FEES_ACCOUNT, postLedgerEntry, walletAccount } from "@/lib/ledger";
import type { Order } from "@/lib/orders";
import { getInstallmentsSummary, getPaymentHistory } from "@/server/installments-service";
import { MockProvider, setPaymentProvider } from "@/server/payments";
import {
  getCreditView,
  getWalletBalance,
  handlePaymentCallback,
  initiateInstallmentGatewayPayment,
  initiateOrderPayoffGateway,
  InstallmentError,
  payInstallmentFromWallet,
  payoffOrderFromWallet,
} from "@/server/payments/service";
import { store } from "@/server/store";

/**
 * Phase 4 service tests: installment payments, derived penalty,
 * credit release, early payoff, gateway idempotency.
 *
 * The scenario is sequential against the shared in-memory store (like
 * the Phase 3 service tests). Overdue behaviour is exercised here at
 * the service level with explicit `asOf` dates — the same process as
 * the store — because an HTTP smoke test cannot time-travel.
 */

const USER = "u_customer";
const CALLBACK = "http://localhost/api/payments/callback";
const mock = new MockProvider();
const NOW = new Date(Date.UTC(2026, 5, 15)); // 2026-06-15
const DAY = 86_400_000;
const daysFromNow = (n: number) => new Date(NOW.getTime() + n * DAY);

let orderSeq = 0;
let fundSeq = 0;

async function saveActiveOrder(schedule: { amount: number; due: Date }[]): Promise<Order> {
  const total = schedule.reduce((s, i) => s + i.amount, 0);
  const order: Order = {
    id: `ord_test_${++orderSeq}`,
    userId: USER,
    merchantId: "m_digitech",
    productId: "p_headphones",
    totalPrice: total,
    downPayment: 0,
    downPaymentPercent: 10,
    financedAmount: total,
    fee: 0,
    months: schedule.length,
    status: "active",
    schedule: schedule.map((s, i) => ({
      index: i + 1,
      amount: s.amount,
      dueDate: s.due.toISOString(),
      status: "unpaid" as const,
    })),
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  };
  await store.saveOrder(order);
  return order;
}

async function fundWallet(amount: number) {
  const { entry, created } = postLedgerEntry(await store.listLedgerEntries(), {
    id: randomUUID(),
    accountId: walletAccount(USER),
    direction: "credit",
    amount,
    status: "settled",
    refType: "wallet_topup",
    refId: "test-fund",
    idempotencyKey: `test-fund:${++fundSeq}`,
    createdAt: NOW.toISOString(),
  });
  if (created) await store.addLedgerEntry(entry);
}

async function entriesFor(refId: string) {
  return (await store.listLedgerEntries()).filter((e) => e.refId === refId);
}

beforeAll(async () => {
  setPaymentProvider(mock);
  await store.setUserCreditLimit(USER, 100_000_000);
  await fundWallet(50_000_000);
});

describe("wallet installment payment", () => {
  it("on-time payment charges no penalty and releases exactly the installment amount of credit", async () => {
    const order = await saveActiveOrder([
      { amount: 1_000_000, due: daysFromNow(30) },
      { amount: 1_000_000, due: daysFromNow(60) },
      { amount: 1_000_000, due: daysFromNow(90) },
    ]);
    const usedBefore = (await getCreditView(USER)).used;
    const balanceBefore = await getWalletBalance(USER);

    const result = await payInstallmentFromWallet({ orderId: order.id, userId: USER, index: 1, asOf: NOW });
    expect(result.penalty).toBe(0);
    expect(result.total).toBe(1_000_000);
    expect(await getWalletBalance(USER)).toBe(balanceBefore - 1_000_000);
    expect((await getCreditView(USER)).used).toBe(usedBefore - 1_000_000);

    const inst = (await store.getOrder(order.id))?.schedule[0];
    expect(inst?.status).toBe("paid");
    expect(inst?.paidMethod).toBe("wallet");
    expect(inst?.paidAmount).toBe(1_000_000);
    expect(inst?.penaltyPaid).toBe(0);
    expect((await store.getOrder(order.id))?.status).toBe("active");
  });

  it("double payment is rejected and writes nothing", async () => {
    const order = (await store.listOrdersByUser(USER)).find((o) => o.schedule.some((i) => i.status === "paid"));
    expect(order).toBeDefined();
    const entriesBefore = (await store.listLedgerEntries()).length;
    await expect(
      payInstallmentFromWallet({ orderId: order!.id, userId: USER, index: 1, asOf: NOW }),
    ).rejects.toThrowError(InstallmentError);
    try {
      await payInstallmentFromWallet({ orderId: order!.id, userId: USER, index: 1, asOf: NOW });
    } catch (e) {
      expect((e as InstallmentError).code).toBe("already_paid");
    }
    expect((await store.listLedgerEntries()).length).toBe(entriesBefore);
  });

  it("overdue payment charges the engine penalty for the elapsed days, split into a penalty entry", async () => {
    const due = daysFromNow(-10);
    const order = await saveActiveOrder([
      { amount: 2_000_000, due },
      { amount: 2_000_000, due: daysFromNow(20) },
    ]);
    const expectedPenalty = latePenalty({ dueDate: due, paidDate: NOW, installmentAmount: 2_000_000 });
    expect(expectedPenalty).toBe(20_000); // 0.1%/day × 10 days
    const usedBefore = (await getCreditView(USER)).used;
    const balanceBefore = await getWalletBalance(USER);

    const result = await payInstallmentFromWallet({ orderId: order.id, userId: USER, index: 1, asOf: NOW });
    expect(result.penalty).toBe(expectedPenalty);
    expect(result.total).toBe(2_020_000);
    expect(await getWalletBalance(USER)).toBe(balanceBefore - 2_020_000);
    // Credit release is the installment amount only — the penalty was never financed.
    expect((await getCreditView(USER)).used).toBe(usedBefore - 2_000_000);

    const penaltyEntries = (await entriesFor(order.id)).filter((e) => e.refType === "penalty");
    expect(penaltyEntries).toHaveLength(1);
    expect(penaltyEntries[0]).toMatchObject({ accountId: PLATFORM_FEES_ACCOUNT, amount: 20_000, status: "settled" });
    expect((await store.getOrder(order.id))?.schedule[0].penaltyPaid).toBe(20_000);
  });

  it("penalty is capped at the installment amount", async () => {
    const order = await saveActiveOrder([{ amount: 100_000, due: daysFromNow(-2000) }]);
    const result = await payInstallmentFromWallet({ orderId: order.id, userId: USER, index: 1, asOf: NOW });
    expect(result.penalty).toBe(100_000);
    expect(result.total).toBe(200_000);
    expect((await store.getOrder(order.id))?.status).toBe("completed");
  });

  it("insufficient wallet balance is rejected with no ledger writes and no state change", async () => {
    const order = await saveActiveOrder([{ amount: 999_000_000, due: daysFromNow(30) }]);
    const entriesBefore = (await store.listLedgerEntries()).length;
    const balanceBefore = await getWalletBalance(USER);
    let caught: unknown = null;
    try {
      await payInstallmentFromWallet({ orderId: order.id, userId: USER, index: 1, asOf: NOW });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(InstallmentError);
    expect((caught as InstallmentError).code).toBe("insufficient_wallet");
    expect((await store.listLedgerEntries()).length).toBe(entriesBefore);
    expect(await getWalletBalance(USER)).toBe(balanceBefore);
    expect((await store.getOrder(order.id))?.schedule[0].status).toBe("unpaid");
    // Clean up so later totals are unaffected: this order is huge.
    (await store.getOrder(order.id))!.status = "cancelled";
  });
});

describe("early payoff", () => {
  it("payoff total = unpaid amounts + penalty on overdue only; one wallet debit; order completes; credit fully released", async () => {
    const order = await saveActiveOrder([
      { amount: 1_000_000, due: daysFromNow(-10) }, // overdue → penalty 10,000
      { amount: 1_000_000, due: daysFromNow(20) }, // future → no penalty, no rebate
      { amount: 1_000_000, due: daysFromNow(50) },
    ]);
    const usedBefore = (await getCreditView(USER)).used;
    const balanceBefore = await getWalletBalance(USER);

    const result = await payoffOrderFromWallet({ orderId: order.id, userId: USER, asOf: NOW });
    expect(result.total).toBe(3_010_000);
    expect(result.penaltyTotal).toBe(10_000);
    expect(await getWalletBalance(USER)).toBe(balanceBefore - 3_010_000);
    expect((await getCreditView(USER)).used).toBe(usedBefore - 3_000_000);

    const saved = await store.getOrder(order.id);
    expect(saved?.status).toBe("completed");
    expect(saved?.schedule.every((i) => i.status === "paid" && i.paidMethod === "payoff")).toBe(true);

    const walletDebits = (await entriesFor(order.id)).filter(
      (e) => e.accountId === walletAccount(USER) && e.direction === "debit",
    );
    expect(walletDebits).toHaveLength(1);
    expect(walletDebits[0].amount).toBe(3_010_000);
    expect(walletDebits[0].idempotencyKey).toBe(`payoff:${order.id}:wallet`);

    // Paying off again is a conflict, not a second charge.
    let caught: unknown = null;
    try {
      await payoffOrderFromWallet({ orderId: order.id, userId: USER, asOf: NOW });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(InstallmentError);
    expect((caught as InstallmentError).code).toBe("already_completed");
  });
});

describe("gateway installment payment", () => {
  it("applies exactly once, even when the callback replays", async () => {
    const order = await saveActiveOrder([
      { amount: 1_500_000, due: daysFromNow(30) },
      { amount: 1_500_000, due: daysFromNow(60) },
    ]);
    const balanceBefore = await getWalletBalance(USER);
    const usedBefore = (await getCreditView(USER)).used;

    const initiated = await initiateInstallmentGatewayPayment({
      orderId: order.id,
      userId: USER,
      index: 1,
      locale: "fa",
      callbackUrl: CALLBACK,
      asOf: NOW,
    });
    expect(initiated.kind).toBe("redirect");
    if (initiated.kind !== "redirect") return;
    const authority = initiated.payUrl.split("/").pop() ?? "";
    mock.setOutcome(authority, "success");

    const outcome = await handlePaymentCallback(authority, "OK");
    expect(outcome.kind).toBe("verified");
    const inst = (await store.getOrder(order.id))?.schedule[0];
    expect(inst?.status).toBe("paid");
    expect(inst?.paidMethod).toBe("gateway");
    expect(await getWalletBalance(USER)).toBe(balanceBefore); // gateway money never touches the wallet
    expect((await getCreditView(USER)).used).toBe(usedBefore - 1_500_000);

    const entriesAfter = (await store.listLedgerEntries()).length;
    const replay = await handlePaymentCallback(authority, "OK");
    expect(replay.kind === "verified" && replay.alreadyVerified).toBe(true);
    expect((await store.listLedgerEntries()).length).toBe(entriesAfter);
    expect((await getCreditView(USER)).used).toBe(usedBefore - 1_500_000);

    // A fresh gateway attempt for the same installment is an idempotent no-op.
    const again = await initiateInstallmentGatewayPayment({
      orderId: order.id,
      userId: USER,
      index: 1,
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(again.kind).toBe("already_paid");
  });

  it("gateway payoff settles the whole order via a single intent", async () => {
    const order = await saveActiveOrder([
      { amount: 800_000, due: daysFromNow(30) },
      { amount: 800_000, due: daysFromNow(60) },
    ]);
    const usedBefore = (await getCreditView(USER)).used;
    const initiated = await initiateOrderPayoffGateway({
      orderId: order.id,
      userId: USER,
      locale: "fa",
      callbackUrl: CALLBACK,
      asOf: NOW,
    });
    expect(initiated.total).toBe(1_600_000);
    const authority = initiated.payUrl.split("/").pop() ?? "";
    mock.setOutcome(authority, "success");
    const outcome = await handlePaymentCallback(authority, "OK");
    expect(outcome.kind).toBe("verified");
    const saved = await store.getOrder(order.id);
    expect(saved?.status).toBe("completed");
    expect(saved?.schedule.every((i) => i.status === "paid" && i.paidMethod === "payoff")).toBe(true);
    expect((await getCreditView(USER)).used).toBe(usedBefore - 1_600_000);
  });
});

describe("read model (installments service)", () => {
  it("summary and payment history reflect the payments made above", async () => {
    const summary = await getInstallmentsSummary(USER, NOW);
    expect(summary.totalPaid).toBeGreaterThan(0);
    expect(summary.totalOutstanding).toBeGreaterThan(0); // later installments of test orders remain
    const history = await getPaymentHistory(USER);
    expect(history.length).toBeGreaterThan(0);
    expect(history.every((e) => e.refType === "installment" || e.refType === "penalty")).toBe(true);
    expect(history.some((e) => e.refType === "penalty")).toBe(true);
    // Newest first
    const times = history.map((e) => e.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });
});
