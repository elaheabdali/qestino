import { beforeAll, describe, expect, it } from "vitest";
import type { CreditApplication } from "@/lib/credit";
import { walletAccount } from "@/lib/ledger";
import { orderFinancedTotal } from "@/lib/orders";
import { store } from "@/server/store";
import { MockProvider, PaymentError, setPaymentProvider, type PaymentProvider } from "./index";
import {
  createBnplOrder,
  getCreditView,
  getWalletBalance,
  handlePaymentCallback,
  initiateWalletTopUp,
  retryOrderGatewayPayment,
  OrderError,
} from "./service";

/**
 * Service-level tests for the Phase 3 money flows, run against the
 * in-memory store and the mock provider. The scenario is sequential
 * (one shared store), mirroring the runtime smoke test.
 */

const USER = "u_customer";
const CALLBACK = "http://localhost/api/payments/callback";
const mock = new MockProvider();

class FailingProvider implements PaymentProvider {
  readonly name = "failing";
  async requestPayment(): Promise<never> {
    throw new PaymentError("gateway_unreachable", "simulated gateway outage");
  }
  async verifyPayment(): Promise<never> {
    throw new PaymentError("gateway_unreachable", "simulated gateway outage");
  }
}

function ledgerEntriesFor(refId: string) {
  return store.listLedgerEntries().filter((e) => e.refId === refId);
}

beforeAll(() => {
  setPaymentProvider(mock);
  // Seed an approved credit application + limit for the demo customer,
  // exactly what an admin decision in Phase 2 would have produced.
  const app: CreditApplication = {
    id: "app_smoke",
    userId: USER,
    phone: "09120000001",
    status: "approved",
    currentStep: 3,
    fullName: "Smoke Tester",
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
  store.saveCreditApplication(app);
  store.setUserCreditLimit(USER, 100_000_000);
});

let topupAuthority = "";

describe("wallet top-up via the gateway callback", () => {
  it("credits the wallet once on a verified callback", async () => {
    const { intent } = await initiateWalletTopUp({ userId: USER, amount: 5_000_000, locale: "fa", callbackUrl: CALLBACK });
    expect(intent.authority).toContain("mock-");
    topupAuthority = intent.authority;
    mock.setOutcome(intent.authority, "success");
    const outcome = await handlePaymentCallback(intent.authority, "OK");
    expect(outcome.kind).toBe("verified");
    expect(getWalletBalance(USER)).toBe(5_000_000);
    expect(ledgerEntriesFor(intent.id)).toHaveLength(1);
  });

  it("is idempotent: replaying the same callback posts nothing twice", async () => {
    const entriesBefore = store.listLedgerEntries(walletAccount(USER)).length;
    const outcome = await handlePaymentCallback(topupAuthority, "OK");
    expect(outcome.kind).toBe("verified");
    if (outcome.kind === "verified") expect(outcome.alreadyVerified).toBe(true);
    expect(getWalletBalance(USER)).toBe(5_000_000);
    expect(store.listLedgerEntries(walletAccount(USER)).length).toBe(entriesBefore);
  });

  it("a cancelled callback (Status=NOK) fails the intent and credits nothing", async () => {
    const { intent } = await initiateWalletTopUp({ userId: USER, amount: 2_000_000, locale: "fa", callbackUrl: CALLBACK });
    const outcome = await handlePaymentCallback(intent.authority, "NOK");
    expect(outcome.kind).toBe("failed");
    expect(store.getPaymentIntent(intent.id)?.status).toBe("failed");
    expect(getWalletBalance(USER)).toBe(5_000_000);
    expect(ledgerEntriesFor(intent.id)).toHaveLength(0);
  });
});

describe("BNPL orders", () => {
  it("wallet down payment activates the order, builds the schedule and consumes credit", async () => {
    const result = await createBnplOrder({
      userId: USER,
      productId: "p_headphones", // 4,800,000
      months: 6,
      downPaymentPercent: 25,
      payMethod: "wallet",
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(result.kind).toBe("active");
    if (result.kind !== "active") return;
    const order = result.order;
    expect(order.status).toBe("active");
    expect(order.schedule).toHaveLength(6);
    expect(order.downPayment).toBe(1_200_000);
    expect(orderFinancedTotal(order)).toBe(4_032_000); // 3,600,000 + 432,000 fee
    expect(order.schedule.reduce((s, i) => s + i.amount, 0)).toBe(4_032_000);
    expect(getWalletBalance(USER)).toBe(3_800_000);
    expect(getCreditView(USER).used).toBe(4_032_000);
    // wallet debit + activation wrote credit + merchant + platform entries
    const entries = ledgerEntriesFor(order.id);
    expect(entries.map((e) => e.accountId).sort()).toEqual(
      ["credit:u_customer", "merchant:m_digitech", "platform:fees", "wallet:u_customer"].sort(),
    );
  });

  it("gateway failure at the gateway page leaves the order pending with zero pollution", async () => {
    const result = await createBnplOrder({
      userId: USER,
      productId: "p_sneakers", // 3,850,000
      months: 3,
      downPaymentPercent: 10,
      payMethod: "gateway",
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(result.kind).toBe("redirect");
    if (result.kind !== "redirect") return;
    const orderId = result.order.id;
    const authority = result.payUrl.split("/").pop() ?? "";
    const usedBefore = getCreditView(USER).used;
    const entriesBefore = store.listLedgerEntries().length;

    const outcome = await handlePaymentCallback(authority, "NOK");
    expect(outcome.kind).toBe("failed");
    expect(store.getOrder(orderId)?.status).toBe("payment_pending");
    expect(getCreditView(USER).used).toBe(usedBefore);
    expect(store.listLedgerEntries().length).toBe(entriesBefore);
    expect(ledgerEntriesFor(orderId)).toHaveLength(0);

    // Retry with a fresh intent, pay successfully this time.
    const retry = await retryOrderGatewayPayment({ orderId, userId: USER, locale: "fa", callbackUrl: CALLBACK });
    const retryAuthority = retry.payUrl.split("/").pop() ?? "";
    expect(retryAuthority).not.toBe(authority);
    mock.setOutcome(retryAuthority, "success");
    const verified = await handlePaymentCallback(retryAuthority, "OK");
    expect(verified.kind).toBe("verified");
    const order = store.getOrder(orderId);
    expect(order?.status).toBe("active");
    expect(order && orderFinancedTotal(order)).toBe(3_672_900); // 3,465,000 + 207,900 fee
    expect(getCreditView(USER).used).toBe(usedBefore + 3_672_900);

    // Replaying the successful callback changes nothing.
    const entriesAfter = store.listLedgerEntries().length;
    const replay = await handlePaymentCallback(retryAuthority, "OK");
    expect(replay.kind === "verified" && replay.alreadyVerified).toBe(true);
    expect(store.listLedgerEntries().length).toBe(entriesAfter);
    expect(getCreditView(USER).used).toBe(usedBefore + 3_672_900);
  });

  it("gateway request failure is compensated: payment_failed, no entries, no credit", async () => {
    setPaymentProvider(new FailingProvider());
    const usedBefore = getCreditView(USER).used;
    const entriesBefore = store.listLedgerEntries().length;
    try {
      const result = await createBnplOrder({
        userId: USER,
        productId: "p_handbag",
        months: 3,
        downPaymentPercent: 20,
        payMethod: "gateway",
        locale: "fa",
        callbackUrl: CALLBACK,
      });
      expect(result.kind).toBe("gateway_failed");
      if (result.kind !== "gateway_failed") return;
      expect(result.order.status).toBe("payment_failed");
      expect(ledgerEntriesFor(result.order.id)).toHaveLength(0);
    } finally {
      setPaymentProvider(mock);
    }
    expect(getCreditView(USER).used).toBe(usedBefore);
    expect(store.listLedgerEntries().length).toBe(entriesBefore);
  });

  it("blocks a purchase whose financed total exceeds available credit", async () => {
    const view = getCreditView(USER);
    store.setUserCreditLimit(USER, view.used + 1_000_000); // almost no headroom
    try {
      await expect(
        createBnplOrder({
          userId: USER,
          productId: "p_fridge", // 74,000,000
          months: 12,
          downPaymentPercent: 10,
          payMethod: "wallet",
          locale: "fa",
          callbackUrl: CALLBACK,
        }),
      ).rejects.toMatchObject({ code: "insufficient_credit" });
      await expect(
        createBnplOrder({
          userId: USER,
          productId: "p_fridge",
          months: 12,
          downPaymentPercent: 10,
          payMethod: "gateway",
          locale: "fa",
          callbackUrl: CALLBACK,
        }),
      ).rejects.toBeInstanceOf(OrderError);
    } finally {
      store.setUserCreditLimit(USER, 100_000_000);
    }
  });
});
