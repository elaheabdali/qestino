// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { CreditApplication } from "@/lib/credit";
import { createSessionValue, SESSION_COOKIE } from "@/server/auth";
import { MockProvider, setPaymentProvider } from "@/server/payments/index";
import { createBnplOrder, getWalletBalance, initiateWalletTopUp } from "@/server/payments/service";
import { store, type User } from "@/server/store";
import { GET as adminPayoutsGET } from "./admin/payouts/route";
import { POST as installmentPayPOST } from "./installments/[orderId]/[index]/pay/route";
import { POST as ordersPOST } from "./orders/route";
import { GET as orderGET } from "./orders/[id]/route";
import { POST as payoffPOST } from "./orders/[id]/payoff/route";
import { GET as callbackGET } from "./payments/callback/route";
import { POST as topupPOST } from "./wallet/topup/route";

/**
 * Money-flow security tests (Phase 9) — the route handlers themselves,
 * exercised with real HMAC session cookies against the in-memory
 * store and the mock gateway. The scenario is sequential (one shared
 * store), mirroring service.test.ts:
 *
 *   A = the seeded demo customer (u_customer) — owns the money/order.
 *   B = a second customer (fabricated session) — the IDOR attacker.
 *   C = a third customer (fabricated session) — rate-limit hammering,
 *       kept separate so its bucket never pollutes A's.
 *
 * Only next/headers' cookie jar is mocked; sessions are genuine
 * (createSessionValue signs them with the real secret logic).
 */

const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  }),
}));

const CALLBACK = "http://localhost/api/payments/callback";
const mock = new MockProvider();

let customerA: User;
let merchant: User;
let orderId = "";

const strangerB: User = { id: "u_customer_b", phone: "09120000009", role: "customer", createdAt: new Date(0) };
const strangerC: User = { id: "u_customer_c", phone: "09120000008", role: "customer", createdAt: new Date(0) };

function signInAs(user: User | null) {
  if (user) jar.set(SESSION_COOKIE, createSessionValue(user));
  else jar.delete(SESSION_COOKIE);
}

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function params<T extends Record<string, string>>(value: T): { params: Promise<T> } {
  return { params: Promise.resolve(value) };
}

beforeAll(async () => {
  setPaymentProvider(mock);
  customerA = (await store.findUserByPhone("09120000001"))!;
  merchant = (await store.findUserByPhone("09120000002"))!;
  // Approved credit for A, exactly what an admin decision produces.
  const app: CreditApplication = {
    id: "app_security",
    userId: customerA.id,
    phone: customerA.phone,
    status: "approved",
    currentStep: 3,
    fullName: "Security Tester",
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
  await store.setUserCreditLimit(customerA.id, 100_000_000);
});

describe("(a) duplicate payment callback cannot double-credit", () => {
  it("credits the wallet exactly once across two identical callback hits", async () => {
    const { intent } = await initiateWalletTopUp({
      userId: customerA.id,
      amount: 5_000_000,
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    mock.setOutcome(intent.authority, "success");
    const url = `${CALLBACK}?Authority=${intent.authority}&Status=OK`;

    const first = await callbackGET(new Request(url));
    expect(first.status).toBe(307);
    expect(first.headers.get("location")).toContain("payment=success");
    expect(await getWalletBalance(customerA.id)).toBe(5_000_000);

    // The replay: gateway retry / user refresh of the callback URL.
    const replay = await callbackGET(new Request(url));
    expect(replay.status).toBe(307);
    expect(replay.headers.get("location")).toContain("payment=success");
    expect(await getWalletBalance(customerA.id)).toBe(5_000_000);
    expect((await store.listLedgerEntries()).filter((e) => e.refId === intent.id)).toHaveLength(1);
  });
});

describe("scenario setup: A buys with the wallet", () => {
  it("creates A's active order (the IDOR target)", async () => {
    const result = await createBnplOrder({
      userId: customerA.id,
      productId: "p_headphones",
      months: 6,
      downPaymentPercent: 25,
      payMethod: "wallet",
      locale: "fa",
      callbackUrl: CALLBACK,
    });
    expect(result.kind).toBe("active");
    if (result.kind === "active") orderId = result.order.id;
    expect(orderId).not.toBe("");
  });
});

describe("(b) role gates on the API", () => {
  it("rejects a customer session on an admin-only endpoint with 403", async () => {
    signInAs(customerA);
    const res = await adminPayoutsGET();
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "forbidden" });
  });

  it("rejects a missing session on an admin-only endpoint with 401", async () => {
    signInAs(null);
    const res = await adminPayoutsGET();
    expect(res.status).toBe(401);
  });
});

describe("(c) a merchant cannot use customer money endpoints", () => {
  it("rejects a merchant session on wallet top-up with 403", async () => {
    signInAs(merchant);
    const res = await topupPOST(jsonRequest("http://localhost/api/wallet/topup", { amount: 100_000 }));
    expect(res.status).toBe(403);
  });
});

describe("(d) IDOR: customer B cannot reach customer A's order", () => {
  it("cannot read A's order (404, existence not leaked)", async () => {
    signInAs(strangerB);
    const res = await orderGET(new Request(`http://localhost/api/orders/${orderId}`), params({ id: orderId }));
    expect(res.status).toBe(404);
  });

  it("cannot pay an installment of A's order (404)", async () => {
    signInAs(strangerB);
    const res = await installmentPayPOST(
      jsonRequest(`http://localhost/api/installments/${orderId}/1/pay`, { method: "wallet" }),
      params({ orderId, index: "1" }),
    );
    expect(res.status).toBe(404);
  });

  it("cannot pay off A's order (404)", async () => {
    signInAs(strangerB);
    const res = await payoffPOST(
      jsonRequest(`http://localhost/api/orders/${orderId}/payoff`, { method: "wallet" }),
      params({ id: orderId }),
    );
    expect(res.status).toBe(404);
  });

  it("A's order and wallet are untouched by B's attempts", async () => {
    const order = await store.getOrder(orderId);
    expect(order?.status).toBe("active");
    expect(order?.schedule.every((i) => i.status === "unpaid")).toBe(true);
    expect(await getWalletBalance(customerA.id)).toBe(5_000_000 - 1_200_000);
  });
});

describe("(e) amount validation rejects zero/negative/out-of-range", () => {
  it("rejects a zero top-up with 400", async () => {
    signInAs(customerA);
    const res = await topupPOST(jsonRequest("http://localhost/api/wallet/topup", { amount: 0 }));
    expect(res.status).toBe(400);
  });

  it("rejects a negative top-up with 400", async () => {
    signInAs(customerA);
    const res = await topupPOST(jsonRequest("http://localhost/api/wallet/topup", { amount: -250_000 }));
    expect(res.status).toBe(400);
  });

  it("rejects a non-numeric top-up amount with 400", async () => {
    signInAs(customerA);
    const res = await topupPOST(jsonRequest("http://localhost/api/wallet/topup", { amount: "100000" }));
    expect(res.status).toBe(400);
  });

  it("rejects a checkout with a below-minimum down payment with 400", async () => {
    signInAs(customerA);
    const res = await ordersPOST(
      jsonRequest("http://localhost/api/orders", {
        productId: "p_phone",
        months: 6,
        downPaymentPercent: 5,
        payMethod: "wallet",
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("rate limiting on payment initiation (Phase 9)", () => {
  it("allows 10 top-up starts for C, then answers 429", async () => {
    signInAs(strangerC);
    for (let i = 0; i < 10; i++) {
      const res = await topupPOST(jsonRequest("http://localhost/api/wallet/topup", { amount: 1_000 }));
      expect(res.status).toBe(200);
    }
    const blocked = await topupPOST(jsonRequest("http://localhost/api/wallet/topup", { amount: 1_000 }));
    expect(blocked.status).toBe(429);
    await expect(blocked.json()).resolves.toEqual({ error: "rate_limited" });
  });
});
