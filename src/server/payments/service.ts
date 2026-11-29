import { randomUUID } from "node:crypto";
import { buildSchedule } from "@/lib/installments";
import {
  PLATFORM_FEES_ACCOUNT,
  creditAccount,
  deriveBalance,
  merchantAccount,
  postLedgerEntry,
  walletAccount,
  type LedgerEntry,
} from "@/lib/ledger";
import { assertMoney } from "@/lib/money";
import { availableCredit, commissionSplit, orderFinancedTotal, usedCredit, type Order } from "@/lib/orders";
import { store, type PaymentIntent } from "@/server/store";
import { getPaymentProvider } from "./index";
import { PaymentError } from "./provider";

/**
 * Payment + order service — every money movement in Phase 3 goes
 * through here. Routes and pages stay thin.
 *
 * Idempotency design (the interview-defensible part):
 *  - A PaymentIntent is verified at most once: handleCallback returns
 *    the stored result for an already-verified intent and performs NO
 *    side effects, so a replayed callback (user refresh, gateway
 *    retry) can never double-post.
 *  - Every ledger posting uses a deterministic idempotency key derived
 *    from the domain event (topup:<intentId>, order:<orderId>:credit,
 *    …), and the ledger itself refuses duplicate keys — two layers,
 *    either of which alone would be enough.
 *
 * Recovery design:
 *  - Gateway request throws → intent failed; for orders the order is
 *    marked payment_failed, with ZERO ledger entries and ZERO credit
 *    consumed, and a retry creates a brand-new intent for the same order.
 *  - Payer cancels/fails at the gateway (callback Status=NOK) → intent
 *    failed, order stays payment_pending with a retry CTA.
 *  - Credit is consumed exactly once: at order activation.
 */

const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------------ */
/* Ledger helpers                                                      */
/* ------------------------------------------------------------------ */

function postToLedger(input: {
  accountId: string;
  direction: "credit" | "debit";
  amount: number;
  status: "settled" | "pending";
  refType: LedgerEntry["refType"];
  refId: string;
  idempotencyKey: string;
  memo?: string;
}): LedgerEntry {
  const { entry, created } = postLedgerEntry(store.listLedgerEntries(), {
    id: randomUUID(),
    createdAt: nowIso(),
    ...input,
  });
  if (created) store.addLedgerEntry(entry);
  return entry;
}

export function getWalletBalance(userId: string): number {
  return deriveBalance(store.listLedgerEntries(), walletAccount(userId));
}

export function getCreditView(userId: string): { creditLimit: number; used: number; available: number } {
  const user = store.findUserById(userId);
  const creditLimit = user?.creditLimit ?? 0;
  const orders = store.listOrdersByUser(userId);
  const used = usedCredit(orders);
  return { creditLimit, used, available: availableCredit(creditLimit, orders) };
}

/* ------------------------------------------------------------------ */
/* Intents                                                             */
/* ------------------------------------------------------------------ */

function newIntent(input: {
  userId: string;
  purpose: PaymentIntent["purpose"];
  refId: string;
  amount: number;
  locale: string;
  idempotencyKey: string;
}): PaymentIntent {
  const ts = nowIso();
  return {
    id: randomUUID(),
    authority: "", // filled after the gateway request succeeds
    status: "initiated",
    provider: getPaymentProvider().name,
    createdAt: ts,
    updatedAt: ts,
    ...input,
  };
}

function touchIntent(intent: PaymentIntent): PaymentIntent {
  intent.updatedAt = nowIso();
  store.savePaymentIntent(intent);
  return intent;
}

/**
 * Ask the gateway for a payment page for an intent.
 * On PaymentError the intent is marked failed and the error rethrown —
 * the caller decides the domain compensation (e.g. order → payment_failed).
 */
async function requestGatewayPayment(
  intent: PaymentIntent,
  callbackUrl: string,
  description: string,
): Promise<{ payUrl: string }> {
  const provider = getPaymentProvider();
  try {
    const result = await provider.requestPayment({
      amount: intent.amount,
      description,
      callbackUrl,
      metadata: { locale: intent.locale, intentId: intent.id },
    });
    intent.authority = result.authority;
    touchIntent(intent);
    return { payUrl: result.payUrl };
  } catch (cause) {
    intent.status = "failed";
    touchIntent(intent);
    throw cause instanceof PaymentError
      ? cause
      : new PaymentError("gateway_request_failed", String(cause));
  }
}

/* ------------------------------------------------------------------ */
/* Wallet top-up                                                       */
/* ------------------------------------------------------------------ */

export async function initiateWalletTopUp(input: {
  userId: string;
  amount: number;
  locale: string;
  callbackUrl: string;
}): Promise<{ intent: PaymentIntent; payUrl: string }> {
  assertMoney(input.amount, "amount");
  if (input.amount <= 0) throw new RangeError("top-up amount must be positive");
  const intent = newIntent({
    userId: input.userId,
    purpose: "wallet_topup",
    refId: "", // set to its own id below
    amount: input.amount,
    locale: input.locale,
    idempotencyKey: `topup-intent:${randomUUID()}`,
  });
  intent.refId = intent.id;
  store.savePaymentIntent(intent);
  const { payUrl } = await requestGatewayPayment(intent, input.callbackUrl, "Qestino wallet top-up");
  return { intent, payUrl };
}

/* ------------------------------------------------------------------ */
/* Callback — the single entry point both gateways return to           */
/* ------------------------------------------------------------------ */

export type CallbackOutcome =
  | { kind: "verified"; intent: PaymentIntent; alreadyVerified: boolean }
  | { kind: "failed"; intent: PaymentIntent; reason: "cancelled_by_user" | "verify_failed" };

export async function handlePaymentCallback(authority: string, status: string): Promise<CallbackOutcome> {
  const intent = store.getPaymentIntentByAuthority(authority);
  if (!intent) throw new PaymentError("unknown_authority", `No payment intent for authority ${authority}`);

  // Replay of an already-verified callback: return the stored result,
  // post nothing, change nothing.
  if (intent.status === "verified") {
    return { kind: "verified", intent, alreadyVerified: true };
  }

  // The payer cancelled or the gateway reported failure (Zarinpal: Status=NOK).
  // The intent dies; the domain object does NOT — a wallet top-up simply
  // never happened, and an order stays payment_pending for retry.
  if (status !== "OK") {
    intent.status = "failed";
    touchIntent(intent);
    return { kind: "failed", intent, reason: "cancelled_by_user" };
  }

  let refId: string;
  try {
    const verified = await getPaymentProvider().verifyPayment({ authority, amount: intent.amount });
    refId = verified.refId;
  } catch {
    intent.status = "failed";
    touchIntent(intent);
    return { kind: "failed", intent, reason: "verify_failed" };
  }

  intent.status = "verified";
  intent.gatewayRefId = refId;
  touchIntent(intent);

  if (intent.purpose === "wallet_topup") {
    postToLedger({
      accountId: walletAccount(intent.userId),
      direction: "credit",
      amount: intent.amount,
      status: "settled",
      refType: "wallet_topup",
      refId: intent.id,
      idempotencyKey: `topup:${intent.id}`,
      memo: "Wallet top-up via gateway",
    });
  } else if (intent.purpose === "order_downpayment") {
    const order = store.getOrder(intent.refId);
    if (order && order.status !== "active") activateOrder(order);
  }

  return { kind: "verified", intent, alreadyVerified: false };
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

/**
 * Activate an order: consume credit and write the activation entries.
 * Safe to call twice — deterministic ledger keys + the status check
 * make the second call a no-op.
 *
 * Entries written at activation:
 *  - credit:<userId>  debit  financedTotal          settled (credit now in use)
 *  - merchant:<id>    credit totalPrice − commission pending (settled in Phase 5)
 *  - platform:fees    credit commission              pending
 * The down payment itself is external cash (gateway) or a separate
 * wallet debit (wallet path) — it is not part of the financed books.
 */
export function activateOrder(order: Order): Order {
  if (order.status === "active") return order;
  const merchant = store.getMerchant(order.merchantId);
  const { commission, merchantAmount } = commissionSplit(order.totalPrice, merchant?.commissionPercent ?? 0);
  const financedTotal = orderFinancedTotal(order);

  postToLedger({
    accountId: creditAccount(order.userId),
    direction: "debit",
    amount: financedTotal,
    status: "settled",
    refType: "order",
    refId: order.id,
    idempotencyKey: `order:${order.id}:credit`,
    memo: "BNPL credit used",
  });
  postToLedger({
    accountId: merchantAccount(order.merchantId),
    direction: "credit",
    amount: merchantAmount,
    status: "pending",
    refType: "order",
    refId: order.id,
    idempotencyKey: `order:${order.id}:merchant`,
    memo: "Merchant settlement (pending)",
  });
  if (commission > 0) {
    postToLedger({
      accountId: PLATFORM_FEES_ACCOUNT,
      direction: "credit",
      amount: commission,
      status: "pending",
      refType: "order",
      refId: order.id,
      idempotencyKey: `order:${order.id}:fees`,
      memo: "Platform commission (pending)",
    });
  }

  order.status = "active";
  order.updatedAt = nowIso();
  store.saveOrder(order);
  return order;
}

export type CreateOrderError =
  | "product_not_found"
  | "no_credit"
  | "insufficient_credit"
  | "insufficient_wallet"
  | "invalid_terms";

export class OrderError extends Error {
  readonly code: CreateOrderError;
  constructor(code: CreateOrderError) {
    super(code);
    this.name = "OrderError";
    this.code = code;
  }
}

export interface CreateOrderInput {
  userId: string;
  productId: string;
  months: number;
  downPaymentPercent: number; // 10–50
  payMethod: "gateway" | "wallet";
  locale: string;
  callbackUrl: string;
}

export type CreateOrderResult =
  | { kind: "active"; order: Order } // paid from wallet
  | { kind: "redirect"; order: Order; payUrl: string } // gateway down payment
  | { kind: "gateway_failed"; order: Order; error: PaymentError }; // compensated: payment_failed, no entries

export async function createBnplOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const product = store.getProduct(input.productId);
  if (!product || !product.active) throw new OrderError("product_not_found");

  const user = store.findUserById(input.userId);
  const application = store.getCreditApplicationByUser(input.userId);
  if (!user?.creditLimit || application?.status !== "approved") throw new OrderError("no_credit");

  if (![3, 6, 12].includes(input.months) || input.downPaymentPercent < 10 || input.downPaymentPercent > 50) {
    throw new OrderError("invalid_terms");
  }

  const schedule = buildSchedule({
    principal: product.price,
    downPaymentPercent: input.downPaymentPercent,
    months: input.months,
  });
  const financedTotal = schedule.financedTotal;

  const orders = store.listOrdersByUser(input.userId);
  if (financedTotal > availableCredit(user.creditLimit, orders)) {
    throw new OrderError("insufficient_credit");
  }

  if (input.payMethod === "wallet" && getWalletBalance(input.userId) < schedule.downPayment) {
    throw new OrderError("insufficient_wallet");
  }

  const ts = nowIso();
  const order: Order = {
    id: randomUUID(),
    userId: input.userId,
    merchantId: product.merchantId,
    productId: product.id,
    totalPrice: product.price,
    downPayment: schedule.downPayment,
    downPaymentPercent: input.downPaymentPercent,
    financedAmount: schedule.financedBase,
    fee: schedule.serviceFee,
    months: input.months,
    status: "payment_pending",
    schedule: schedule.installments.map((i) => ({
      index: i.index,
      amount: i.amount,
      dueDate: i.dueDate.toISOString(),
      status: "unpaid" as const,
    })),
    createdAt: ts,
    updatedAt: ts,
  };
  store.saveOrder(order);

  if (input.payMethod === "wallet") {
    // Wallet path: debit the down payment and activate in one step.
    // (Single-threaded in-memory store ⇒ no interleaving between the
    // debit and activation; with Prisma this becomes one transaction.)
    postToLedger({
      accountId: walletAccount(input.userId),
      direction: "debit",
      amount: order.downPayment,
      status: "settled",
      refType: "order",
      refId: order.id,
      idempotencyKey: `order:${order.id}:wallet-downpayment`,
      memo: "Order down payment from wallet",
    });
    activateOrder(order);
    return { kind: "active", order };
  }

  // Gateway path: a fresh intent for this order's down payment.
  const intent = newIntent({
    userId: input.userId,
    purpose: "order_downpayment",
    refId: order.id,
    amount: order.downPayment,
    locale: input.locale,
    idempotencyKey: `order-intent:${order.id}:${randomUUID()}`,
  });
  store.savePaymentIntent(intent);
  try {
    const { payUrl } = await requestGatewayPayment(intent, input.callbackUrl, `Qestino order ${order.id} down payment`);
    return { kind: "redirect", order, payUrl };
  } catch (error) {
    // Compensation: the gateway could not even create the payment.
    // No ledger entries were posted and no credit was consumed — the
    // order is simply marked payment_failed and can be retried.
    order.status = "payment_failed";
    order.updatedAt = nowIso();
    store.saveOrder(order);
    return { kind: "gateway_failed", order, error: error as PaymentError };
  }
}

/** Retry the down payment for a payment_pending / payment_failed order via the gateway. */
export async function retryOrderGatewayPayment(input: {
  orderId: string;
  userId: string;
  locale: string;
  callbackUrl: string;
}): Promise<{ payUrl: string }> {
  const order = store.getOrder(input.orderId);
  if (!order || order.userId !== input.userId) throw new OrderError("product_not_found");
  if (order.status !== "payment_pending" && order.status !== "payment_failed") {
    throw new OrderError("invalid_terms");
  }
  const intent = newIntent({
    userId: input.userId,
    purpose: "order_downpayment",
    refId: order.id,
    amount: order.downPayment,
    locale: input.locale,
    idempotencyKey: `order-intent:${order.id}:${randomUUID()}`,
  });
  store.savePaymentIntent(intent);
  try {
    const { payUrl } = await requestGatewayPayment(intent, input.callbackUrl, `Qestino order ${order.id} down payment (retry)`);
    if (order.status === "payment_failed") {
      order.status = "payment_pending";
      order.updatedAt = nowIso();
      store.saveOrder(order);
    }
    return { payUrl };
  } catch (error) {
    order.status = "payment_failed";
    order.updatedAt = nowIso();
    store.saveOrder(order);
    throw error;
  }
}

/** Pay a pending/failed order's down payment from the wallet instead. */
export function payOrderFromWallet(input: { orderId: string; userId: string }): Order {
  const order = store.getOrder(input.orderId);
  if (!order || order.userId !== input.userId) throw new OrderError("product_not_found");
  if (order.status !== "payment_pending" && order.status !== "payment_failed") {
    throw new OrderError("invalid_terms");
  }
  if (getWalletBalance(input.userId) < order.downPayment) throw new OrderError("insufficient_wallet");
  postToLedger({
    accountId: walletAccount(input.userId),
    direction: "debit",
    amount: order.downPayment,
    status: "settled",
    refType: "order",
    refId: order.id,
    idempotencyKey: `order:${order.id}:wallet-downpayment`,
    memo: "Order down payment from wallet",
  });
  return activateOrder(order);
}
