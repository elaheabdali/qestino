import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { CreditApplication } from "@/lib/credit";
import { MockProvider, setPaymentProvider } from "@/server/payments";
import {
  createBnplOrder,
  handlePaymentCallback,
  initiateWalletTopUp,
  payInstallmentFromWallet,
} from "@/server/payments/service";
import { runReconciliation } from "@/server/reconciliation";
import { settleMerchant } from "@/server/settlements";
import { store, type PaymentIntent } from "@/server/store";

/**
 * Phase 5 reconciliation tests: the checker must PASS on a clean,
 * fully-flowed store, and FLAG injected tampering — a duplicated
 * idempotency key (posted directly, bypassing the ledger guard), a
 * verified intent with no postings (orphan), and a mutated amount.
 */

const USER = "u_customer";
const CALLBACK = "http://localhost/api/payments/callback";
const mock = new MockProvider();

beforeAll(async () => {
  setPaymentProvider(mock);
  const app: CreditApplication = {
    id: "app_recon",
    userId: USER,
    phone: "09120000001",
    status: "approved",
    currentStep: 3,
    fullName: "Recon Tester",
    nationalId: "1234567891",
    birthDate: "1991-03-21",
    jobType: "employee",
    employer: "Test Co",
    monthlyIncome: 20_000_000,
    workExperienceYears: 5,
    requestedAmount: 100_000_000,
    documents: [],
    adminDecision: { creditLimit: 100_000_000, decidedBy: "u_admin", decidedAt: new Date().toISOString() },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    submittedAt: new Date().toISOString(),
  };
  await store.saveCreditApplication(app);
  await store.setUserCreditLimit(USER, 100_000_000);

  // Clean flow: top-up → buy → pay an installment → settle the merchant.
  const { intent } = await initiateWalletTopUp({ userId: USER, amount: 5_000_000, locale: "fa", callbackUrl: CALLBACK });
  mock.setOutcome(intent.authority, "success");
  await handlePaymentCallback(intent.authority, "OK");
  const result = await createBnplOrder({
    userId: USER,
    productId: "p_headphones",
    months: 6,
    downPaymentPercent: 25,
    payMethod: "wallet",
    locale: "fa",
    callbackUrl: CALLBACK,
  });
  if (result.kind !== "active") throw new Error("order did not activate");
  await payInstallmentFromWallet({ orderId: result.order.id, userId: USER, index: 1 });
  await settleMerchant({ adminId: "u_admin", merchantId: "m_digitech" });
});

describe("reconciliation", () => {
  it("passes every check on a clean, fully-flowed store", async () => {
    const report = await runReconciliation();
    for (const check of report.checks) {
      expect(check.flagged, `check ${check.id} flagged: ${JSON.stringify(check.flagged)}`).toHaveLength(0);
      expect(check.passed).toBe(true);
    }
    expect(report.allPassed).toBe(true);
  });

  it("flags a duplicated idempotency key injected directly into the store", async () => {
    const original = (await store.listLedgerEntries()).find((e) => e.idempotencyKey.startsWith("topup:"));
    if (!original) throw new Error("no top-up entry to clone");
    await store.addLedgerEntry({ ...original, id: randomUUID() });
    const check = (await runReconciliation()).checks.find((c) => c.id === "idempotency");
    expect(check?.passed).toBe(false);
    expect(check?.flagged.some((f) => f.entityId === original.idempotencyKey)).toBe(true);
  });

  it("flags a verified intent that produced no postings (orphan)", async () => {
    const orphan: PaymentIntent = {
      id: randomUUID(),
      authority: `mock-${randomUUID()}`,
      userId: USER,
      purpose: "wallet_topup",
      refId: "",
      amount: 999_000,
      status: "verified",
      idempotencyKey: `topup-intent:${randomUUID()}`,
      locale: "fa",
      provider: "mock",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    orphan.refId = orphan.id;
    await store.savePaymentIntent(orphan);
    const report = await runReconciliation();
    const topups = report.checks.find((c) => c.id === "topups");
    expect(topups?.passed).toBe(false);
    expect(topups?.flagged.some((f) => f.entityId === orphan.id)).toBe(true);
    const orphans = report.checks.find((c) => c.id === "orphans");
    expect(orphans?.passed).toBe(false);
    expect(orphans?.flagged.some((f) => f.entityId === orphan.id)).toBe(true);
  });

  it("flags a merchant-share amount that no longer matches the order split", async () => {
    const share = (await store.listLedgerEntries()).find((e) => e.idempotencyKey.endsWith(":merchant"));
    if (!share) throw new Error("no merchant entry to tamper");
    await store.updateLedgerEntry({ ...share, amount: share.amount + 1 });
    const check = (await runReconciliation()).checks.find((c) => c.id === "order_books");
    expect(check?.passed).toBe(false);
    expect(check?.flagged.some((f) => f.entityId === share.refId)).toBe(true);
  });
});
