import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { CreditApplication } from "@/lib/credit";
import { buildSchedule } from "@/lib/installments";
import { merchantAccount, postLedgerEntry, type LedgerEntryInput } from "@/lib/ledger";
import type { Order } from "@/lib/orders";
import { decideCreditApplication } from "./credit";
import { notify, subscribeToNotifications } from "./notifications";
import { activateOrder } from "./payments/service";
import { decidePayout, refundOrder, requestPayout, settleMerchant } from "./settlements";
import { store } from "./store";

/**
 * Phase 6 notifications: records are created by the real flows
 * (credit decision, order activation, settlement, payout decision,
 * refund), the read/unread bookkeeping is exact, and the SSE bus
 * delivers live events to subscribers of that user only.
 */

const NOW_ISO = new Date().toISOString();

async function post(input: Omit<LedgerEntryInput, "id" | "createdAt">) {
  const { entry, created } = postLedgerEntry(await store.listLedgerEntries(), {
    id: randomUUID(),
    createdAt: NOW_ISO,
    ...input,
  });
  if (created) await store.addLedgerEntry(entry);
  return entry;
}

function submittedApp(id: string, userId: string, phone: string): CreditApplication {
  return {
    id,
    userId,
    phone,
    status: "submitted",
    currentStep: 3,
    fullName: "Test Applicant",
    nationalId: "1234567891",
    birthDate: "1991-03-21",
    jobType: "employee",
    employer: "Test Co",
    monthlyIncome: 20_000_000,
    workExperienceYears: 5,
    requestedAmount: 50_000_000,
    documents: [],
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    submittedAt: NOW_ISO,
  };
}

describe("credit decision notifications", () => {
  it("approval notifies the customer; rejection notifies with its own kind", async () => {
    await store.saveCreditApplication(submittedApp("app_n1", "u_customer", "09120000001"));
    await decideCreditApplication({ adminId: "u_admin", applicationId: "app_n1", action: "approve", creditLimit: 60_000_000 });
    expect((await store.listNotifications("u_customer")).filter((n) => n.kind === "credit_approved")).toHaveLength(1);
    expect(await store.countUnreadNotifications("u_customer")).toBe(1);

    await store.saveCreditApplication(submittedApp("app_n2", "u_merchant", "09120000002"));
    await decideCreditApplication({ adminId: "u_admin", applicationId: "app_n2", action: "reject", reason: "Incomplete documents" });
    expect((await store.listNotifications("u_merchant")).filter((n) => n.kind === "credit_rejected")).toHaveLength(1);
  });

  it("mark-read flow: one, then all", async () => {
    const first = (await store.listNotifications("u_customer"))[0];
    await store.markNotificationsRead("u_customer", first.id);
    expect(await store.countUnreadNotifications("u_customer")).toBe(0);
    await notify({ userId: "u_merchant", kind: "settlement_created", refId: "x1", titleFa: "الف", titleEn: "A", bodyFa: "ب", bodyEn: "B" });
    await notify({ userId: "u_merchant", kind: "payout_approved", refId: "x2", titleFa: "الف", titleEn: "A", bodyFa: "ب", bodyEn: "B" });
    expect(await store.countUnreadNotifications("u_merchant")).toBe(3); // + the credit_rejected above
    await store.markNotificationsRead("u_merchant");
    expect(await store.countUnreadNotifications("u_merchant")).toBe(0);
  });
});

describe("settlement + payout notifications", () => {
  it("settling notifies the merchant; payout decisions notify both ways", async () => {
    await post({
      accountId: merchantAccount("m_digitech"),
      direction: "credit",
      amount: 1_000_000,
      refType: "order",
      refId: "ord_n1",
      idempotencyKey: "order:ord_n1:merchant",
      status: "pending",
    });
    const settlement = await settleMerchant({ adminId: "u_admin", merchantId: "m_digitech" });
    expect(
      (await store.listNotifications("u_merchant")).filter((n) => n.kind === "settlement_created" && n.refId === settlement.id),
    ).toHaveLength(1);

    const req = await requestPayout({ merchantId: "m_digitech", amount: 400_000 });
    await decidePayout({ adminId: "u_admin", requestId: req.id, approve: true });
    expect((await store.listNotifications("u_merchant")).filter((n) => n.kind === "payout_approved" && n.refId === req.id)).toHaveLength(1);

    const req2 = await requestPayout({ merchantId: "m_digitech", amount: 100_000 });
    await decidePayout({ adminId: "u_admin", requestId: req2.id, approve: false, note: "Bank details incomplete" });
    const rejected = (await store.listNotifications("u_merchant")).filter((n) => n.kind === "payout_rejected" && n.refId === req2.id);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].bodyEn).toContain("Bank details incomplete");
  });
});

describe("order + refund notifications", () => {
  it("activation notifies the merchant owner; a refund notifies both sides", async () => {
    const s = buildSchedule({ principal: 2_000_000, downPaymentPercent: 25, months: 4 });
    const order: Order = {
      id: "ord_notify",
      userId: "u_customer",
      merchantId: "m_digitech",
      productId: "p_headphones",
      totalPrice: 2_000_000,
      downPayment: s.downPayment,
      downPaymentPercent: 25,
      financedAmount: s.financedBase,
      fee: s.serviceFee,
      commissionPercent: 4,
      months: 4,
      status: "payment_pending",
      schedule: s.installments.map((i) => ({ index: i.index, amount: i.amount, dueDate: i.dueDate.toISOString(), status: "unpaid" as const })),
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    };
    await store.saveOrder(order);
    await activateOrder(order);
    expect((await store.listNotifications("u_merchant")).filter((n) => n.kind === "order_created" && n.refId === "ord_notify")).toHaveLength(1);

    await refundOrder({ adminId: "u_admin", orderId: "ord_notify" });
    expect((await store.listNotifications("u_customer")).filter((n) => n.kind === "refund_executed")).toHaveLength(1);
    expect((await store.listNotifications("u_merchant")).filter((n) => n.kind === "refund_executed")).toHaveLength(1);
  });
});

describe("SSE bus", () => {
  it("delivers live events to that user's subscribers only, until unsubscribed", async () => {
    const seen: string[] = [];
    const unsubscribe = subscribeToNotifications("u_admin", (n) => seen.push(n.kind));
    await notify({ userId: "u_admin", kind: "settlement_created", titleFa: "الف", titleEn: "A", bodyFa: "ب", bodyEn: "B" });
    await notify({ userId: "u_customer", kind: "settlement_created", titleFa: "الف", titleEn: "A", bodyFa: "ب", bodyEn: "B" });
    expect(seen).toEqual(["settlement_created"]);
    unsubscribe();
    await notify({ userId: "u_admin", kind: "payout_approved", titleFa: "الف", titleEn: "A", bodyFa: "ب", bodyEn: "B" });
    expect(seen).toHaveLength(1);
  });
});
