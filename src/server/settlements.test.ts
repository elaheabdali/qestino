import { beforeAll, describe, expect, it } from "vitest";
import type { CreditApplication } from "@/lib/credit";
import { PLATFORM_FEES_ACCOUNT, deriveBalance, merchantAccount, walletAccount } from "@/lib/ledger";
import { usedCredit } from "@/lib/orders";
import { MockProvider, setPaymentProvider } from "@/server/payments";
import {
  createBnplOrder,
  getCreditView,
  getWalletBalance,
  handlePaymentCallback,
  initiateWalletTopUp,
  payInstallmentFromWallet,
} from "@/server/payments/service";
import {
  SettlementError,
  decidePayout,
  getMerchantFinance,
  refundOrder,
  requestPayout,
  settleMerchant,
  settleOrdersShares,
} from "@/server/settlements";
import { store } from "@/server/store";

/**
 * Phase 5 service tests: settlements, payouts, refunds.
 * Sequential scenario against the shared in-memory store, mirroring
 * the runtime smoke test. All expected numbers are worked out in the
 * comments from the Phase 3 posting rules:
 *  - headphones 4,800,000 @ DigiTech 4% → share 4,608,000, fee 192,000
 *  - sneakers   3,850,000 @ Modino  6% → share 3,619,000, fee 231,000
 *  - watch      9,700,000 @ DigiTech 4% → share 9,312,000, fee 388,000
 */

const USER = "u_customer";
const ADMIN = "u_admin";
const CALLBACK = "http://localhost/api/payments/callback";
const mock = new MockProvider();

async function topUp(amount: number) {
  const { intent } = await initiateWalletTopUp({ userId: USER, amount, locale: "fa", callbackUrl: CALLBACK });
  mock.setOutcome(intent.authority, "success");
  const outcome = await handlePaymentCallback(intent.authority, "OK");
  expect(outcome.kind).toBe("verified");
}

beforeAll(async () => {
  setPaymentProvider(mock);
  const app: CreditApplication = {
    id: "app_p5",
    userId: USER,
    phone: "09120000001",
    status: "approved",
    currentStep: 3,
    fullName: "Phase Five Tester",
    nationalId: "1234567891",
    birthDate: "1991-03-21",
    jobType: "employee",
    employer: "Test Co",
    monthlyIncome: 20_000_000,
    workExperienceYears: 5,
    requestedAmount: 100_000_000,
    documents: [],
    adminDecision: { creditLimit: 100_000_000, decidedBy: ADMIN, decidedAt: new Date().toISOString() },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    submittedAt: new Date().toISOString(),
  };
  await store.saveCreditApplication(app);
  await store.setUserCreditLimit(USER, 100_000_000);
});

let headphonesOrderId = "";
let sneakersOrderId = "";
let watchOrderId = "";

describe("settlements flip pending shares into available balance", () => {
  it("books the merchant share as pending at activation, unavailable until settled", async () => {
    await topUp(5_000_000);
    const result = await createBnplOrder({
      userId: USER,
      productId: "p_headphones",
      months: 6,
      downPaymentPercent: 25,
      payMethod: "wallet",
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(result.kind).toBe("active");
    if (result.kind !== "active") return;
    headphonesOrderId = result.order.id;

    const finance = await getMerchantFinance("m_digitech");
    expect(finance.pendingSettlement).toBe(4_608_000);
    expect(finance.availableBalance).toBe(0);
    expect(finance.totalSales).toBe(4_800_000);
    expect(finance.commissionPaid).toBe(192_000);
  });

  it("settling creates a batch, settles the fee alongside, and makes the share available", async () => {
    const batch = await settleMerchant({ adminId: ADMIN, merchantId: "m_digitech" });
    expect(batch.totalAmount).toBe(4_608_000);
    expect(batch.entryIds).toHaveLength(1);
    const finance = await getMerchantFinance("m_digitech");
    expect(finance.pendingSettlement).toBe(0);
    expect(finance.availableBalance).toBe(4_608_000);
    const share = await store.findLedgerByIdempotencyKey(`order:${headphonesOrderId}:merchant`);
    expect(share?.status).toBe("settled");
    expect(share?.settlementId).toBe(batch.id);
    const fee = await store.findLedgerByIdempotencyKey(`order:${headphonesOrderId}:fees`);
    expect(fee?.status).toBe("settled");
    // Settling again finds nothing pending.
    await expect(settleMerchant({ adminId: ADMIN, merchantId: "m_digitech" })).rejects.toThrowError(SettlementError);
  });
});

describe("payouts are decided exactly once against the derived balance", () => {
  it("rejects a request above the available balance", async () => {
    await expect(requestPayout({ merchantId: "m_digitech", amount: 5_000_000 })).rejects.toThrowError(SettlementError);
    try {
      await requestPayout({ merchantId: "m_digitech", amount: 5_000_000 });
    } catch (e) {
      expect((e as SettlementError).code).toBe("exceeds_balance");
    }
  });

  it("approval posts one settled debit and drops the available balance", async () => {
    const request = await requestPayout({ merchantId: "m_digitech", amount: 2_000_000 });
    const decided = await decidePayout({ adminId: ADMIN, requestId: request.id, approve: true });
    expect(decided.status).toBe("approved");
    expect((await getMerchantFinance("m_digitech")).availableBalance).toBe(2_608_000);
    const entries = (await store.listLedgerEntries(merchantAccount("m_digitech"))).filter((e) => e.refType === "payout");
    expect(entries).toHaveLength(1);
    expect(entries[0].amount).toBe(2_000_000);
    expect(entries[0].status).toBe("settled");
  });

  it("a second decision on the same request is a conflict and posts nothing", async () => {
    const request = await requestPayout({ merchantId: "m_digitech", amount: 100_000 });
    await decidePayout({ adminId: ADMIN, requestId: request.id, approve: true });
    const entriesBefore = (await store.listLedgerEntries()).length;
    try {
      await decidePayout({ adminId: ADMIN, requestId: request.id, approve: true });
      expect.unreachable();
    } catch (e) {
      expect((e as SettlementError).code).toBe("already_decided");
    }
    expect(await store.listLedgerEntries()).toHaveLength(entriesBefore);
  });

  it("rejection requires a note and posts no debit", async () => {
    const request = await requestPayout({ merchantId: "m_digitech", amount: 50_000 });
    try {
      await decidePayout({ adminId: ADMIN, requestId: request.id, approve: false });
      expect.unreachable();
    } catch (e) {
      expect((e as SettlementError).code).toBe("note_required");
    }
    const decided = await decidePayout({ adminId: ADMIN, requestId: request.id, approve: false, note: "Incomplete documents" });
    expect(decided.status).toBe("rejected");
    expect((await store.listLedgerEntries(merchantAccount("m_digitech"))).filter((e) => e.refType === "payout")).toHaveLength(2);
  });
});

describe("refund with a pending merchant share voids it", () => {
  it("credits the wallet down payment + paid installments and frees all of the order's credit", async () => {
    const result = await createBnplOrder({
      userId: USER,
      productId: "p_sneakers", // 3,850,000; down 10% = 385,000; installments 1,224,300 × 3
      months: 3,
      downPaymentPercent: 10,
      payMethod: "wallet",
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(result.kind).toBe("active");
    if (result.kind !== "active") return;
    sneakersOrderId = result.order.id;
    expect(await getWalletBalance(USER)).toBe(3_415_000); // 5,000,000 − 1,200,000 − 385,000

    await payInstallmentFromWallet({ orderId: sneakersOrderId, userId: USER, index: 1 });
    expect(await getWalletBalance(USER)).toBe(2_190_700);
    const usedBefore = usedCredit(await store.listOrdersByUser(USER));
    expect(usedBefore).toBe(4_032_000 + 3_672_900 - 1_224_300);

    const { breakdown } = await refundOrder({ adminId: ADMIN, orderId: sneakersOrderId });
    expect(breakdown.walletCredit).toBe(385_000 + 1_224_300);
    expect(breakdown.penaltiesKept).toBe(0);
    expect(breakdown.merchantShareState).toBe("pending");
    expect(await getWalletBalance(USER)).toBe(3_800_000);
    expect((await store.getOrder(sneakersOrderId))?.status).toBe("refunded");
    expect(usedCredit(await store.listOrdersByUser(USER))).toBe(4_032_000); // only headphones remain
    const share = await store.findLedgerByIdempotencyKey(`order:${sneakersOrderId}:merchant`);
    expect(share?.status).toBe("refunded");
    const fee = await store.findLedgerByIdempotencyKey(`order:${sneakersOrderId}:fees`);
    expect(fee?.status).toBe("refunded");
    expect((await getMerchantFinance("m_modino")).availableBalance).toBe(0);
    expect((await getMerchantFinance("m_modino")).pendingSettlement).toBe(0);
  });

  it("a second refund attempt conflicts and credits nothing twice", async () => {
    const entriesBefore = (await store.listLedgerEntries(walletAccount(USER))).length;
    try {
      await refundOrder({ adminId: ADMIN, orderId: sneakersOrderId });
      expect.unreachable();
    } catch (e) {
      expect((e as SettlementError).code).toBe("already_refunded");
    }
    expect(await store.listLedgerEntries(walletAccount(USER))).toHaveLength(entriesBefore);
    expect(await getWalletBalance(USER)).toBe(3_800_000);
  });
});

describe("refund with a settled merchant share claws it back and keeps paid penalties", () => {
  it("posts clawback debits for share and fee, refunds principal but not the penalty", async () => {
    const result = await createBnplOrder({
      userId: USER,
      productId: "p_watch", // 9,700,000; down 25% = 2,425,000; installments 2,570,500 × 3
      months: 3,
      downPaymentPercent: 25,
      payMethod: "wallet",
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(result.kind).toBe("active");
    if (result.kind !== "active") return;
    watchOrderId = result.order.id;
    expect(await getWalletBalance(USER)).toBe(1_375_000);

    // Make installment 1 ten days overdue, then pay it: penalty =
    // floor(2,570,500 × 0.1% × 10) = 25,705.
    const order = await store.getOrder(watchOrderId);
    if (!order) throw new Error("order missing");
    order.schedule[0].dueDate = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await store.saveOrder(order);
    await topUp(5_000_000);
    const paid = await payInstallmentFromWallet({ orderId: watchOrderId, userId: USER, index: 1 });
    expect(paid.penalty).toBe(25_705);
    expect(await getWalletBalance(USER)).toBe(6_375_000 - 2_596_205);

    // Settle DigiTech via the bulk orders action: the watch share joins
    // a batch and becomes available.
    const batches = await settleOrdersShares({ adminId: ADMIN, orderIds: [watchOrderId] });
    expect(batches).toHaveLength(1);
    expect(batches[0].totalAmount).toBe(9_312_000);
    expect((await getMerchantFinance("m_digitech")).availableBalance).toBe(2_508_000 + 9_312_000);

    const { breakdown } = await refundOrder({ adminId: ADMIN, orderId: watchOrderId });
    expect(breakdown.merchantShareState).toBe("settled");
    expect(breakdown.platformFeeState).toBe("settled");
    expect(breakdown.walletCredit).toBe(2_425_000 + 2_570_500);
    expect(breakdown.penaltiesKept).toBe(25_705);
    // Wallet: refunded principal returned, the 25,705 penalty stayed paid.
    expect(await getWalletBalance(USER)).toBe(6_375_000 - 2_596_205 + 4_995_500);
    // Clawbacks offset the settled share and fee exactly.
    expect((await getMerchantFinance("m_digitech")).availableBalance).toBe(2_508_000);
    const clawback = await store.findLedgerByIdempotencyKey(`refund:${watchOrderId}:merchant-clawback`);
    expect(clawback?.amount).toBe(9_312_000);
    expect(clawback?.direction).toBe("debit");
    // platform:fees = headphones fee 192,000 (settled) + watch fee 388,000
    // settled then clawed back (−388,000) + paid penalty 25,705.
    expect(deriveBalance(await store.listLedgerEntries(), PLATFORM_FEES_ACCOUNT)).toBe(192_000 + 25_705);
    // All of the watch order's credit is released.
    expect((await getCreditView(USER)).used).toBe(4_032_000);
  });
});
