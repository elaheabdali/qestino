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
import {
  availableCredit,
  commissionSplit,
  installmentPenalty,
  isFullyPaid,
  orderFinancedTotal,
  payoffTotal,
  usedCredit,
  type Order,
  type OrderInstallment,
} from "@/lib/orders";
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
  installmentIndex?: number;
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
  } else if (intent.purpose === "installment_payment") {
    // Settle exactly this installment. If it was already paid through
    // another path while the payer was at the gateway, settleInstallment
    // is a no-op — combined with the verified-intent short-circuit
    // above and the ledger's idempotency keys, the payment applies once.
    const order = store.getOrder(intent.refId);
    const inst = order?.schedule.find((i) => i.index === intent.installmentIndex);
    if (order && inst) {
      settleInstallment(order, inst, { method: "gateway", asOf: new Date(), walletDebit: false });
    }
  } else if (intent.purpose === "order_payoff") {
    const order = store.getOrder(intent.refId);
    if (order && order.status === "active") {
      applyPayoffSettlement(order, new Date());
    }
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

/* ------------------------------------------------------------------ */
/* Phase 4: installment payments + early payoff                        */
/* ------------------------------------------------------------------ */

export type InstallmentErrorCode =
  | "order_not_found"
  | "installment_not_found"
  | "already_paid"
  | "already_completed"
  | "order_not_active"
  | "insufficient_wallet";

export class InstallmentError extends Error {
  readonly code: InstallmentErrorCode;
  constructor(code: InstallmentErrorCode) {
    super(code);
    this.name = "InstallmentError";
    this.code = code;
  }
}

function findOrderAndInstallment(orderId: string, userId: string, index: number): { order: Order; inst: OrderInstallment } {
  const order = store.getOrder(orderId);
  if (!order || order.userId !== userId) throw new InstallmentError("order_not_found");
  const inst = order.schedule.find((i) => i.index === index);
  if (!inst) throw new InstallmentError("installment_not_found");
  return { order, inst };
}

/**
 * Settle one installment — the single place installment money moves.
 *
 * The penalty is DERIVED at this moment via the engine (installmentPenalty
 * as of `asOf`); it is never read from a stored, growing field. Only the
 * penalty actually paid is persisted (inst.penaltyPaid).
 *
 * Postings (all settled, all with deterministic idempotency keys):
 *  - wallet:<userId>  debit  amount + penalty   (only when walletDebit —
 *    the wallet path; gateway money never touches the wallet)
 *  - credit:<userId>  credit amount             refType=installment —
 *    the repayment; usedCredit is derived from unpaid installments, so
 *    marking the installment paid is what releases the credit
 *  - platform:fees    credit penalty            refType=penalty (if > 0)
 *
 * Idempotent: an already-paid installment is a no-op, and every posting
 * key is refused by the ledger on replay.
 */
export function settleInstallment(
  order: Order,
  inst: OrderInstallment,
  input: { method: "wallet" | "gateway" | "payoff"; asOf: Date; walletDebit: boolean },
): { applied: boolean; penalty: number; total: number } {
  if (inst.status === "paid") {
    return { applied: false, penalty: inst.penaltyPaid ?? 0, total: inst.paidAmount ?? inst.amount };
  }
  const penalty = installmentPenalty(inst, input.asOf);
  const total = inst.amount + penalty;

  if (input.walletDebit) {
    postToLedger({
      accountId: walletAccount(order.userId),
      direction: "debit",
      amount: total,
      status: "settled",
      refType: "installment",
      refId: order.id,
      idempotencyKey: `inst:${order.id}:${inst.index}:wallet`,
      memo: "Installment payment from wallet",
    });
  }
  postToLedger({
    accountId: creditAccount(order.userId),
    direction: "credit",
    amount: inst.amount,
    status: "settled",
    refType: "installment",
    refId: order.id,
    idempotencyKey: `inst:${order.id}:${inst.index}:repayment`,
    memo: "Installment repayment",
  });
  if (penalty > 0) {
    postToLedger({
      accountId: PLATFORM_FEES_ACCOUNT,
      direction: "credit",
      amount: penalty,
      status: "settled",
      refType: "penalty",
      refId: order.id,
      idempotencyKey: `inst:${order.id}:${inst.index}:penalty`,
      memo: "Late penalty",
    });
  }

  inst.status = "paid";
  inst.paidAt = input.asOf.toISOString();
  inst.paidAmount = total;
  inst.penaltyPaid = penalty;
  inst.paidMethod = input.method;
  if (isFullyPaid(order)) order.status = "completed";
  order.updatedAt = nowIso();
  store.saveOrder(order);
  return { applied: true, penalty, total };
}

/** Pay one installment from the wallet. Double payment → already_paid (409 at the route). */
export function payInstallmentFromWallet(input: {
  orderId: string;
  userId: string;
  index: number;
  asOf?: Date;
}): { order: Order; penalty: number; total: number } {
  const { order, inst } = findOrderAndInstallment(input.orderId, input.userId, input.index);
  if (inst.status === "paid") throw new InstallmentError("already_paid");
  if (order.status !== "active") throw new InstallmentError("order_not_active");
  const asOf = input.asOf ?? new Date();
  const total = inst.amount + installmentPenalty(inst, asOf);
  // Balance is checked BEFORE any posting: a rejected payment writes nothing.
  if (getWalletBalance(input.userId) < total) throw new InstallmentError("insufficient_wallet");
  const result = settleInstallment(order, inst, { method: "wallet", asOf, walletDebit: true });
  return { order, penalty: result.penalty, total: result.total };
}

/**
 * Start a gateway payment for one installment. If the installment is
 * already paid (e.g. settled from the wallet while an earlier gateway
 * tab was open), this is an idempotent no-op instead of a new intent.
 */
export async function initiateInstallmentGatewayPayment(input: {
  orderId: string;
  userId: string;
  index: number;
  locale: string;
  callbackUrl: string;
  asOf?: Date;
}): Promise<{ kind: "redirect"; payUrl: string; intent: PaymentIntent } | { kind: "already_paid" }> {
  const { order, inst } = findOrderAndInstallment(input.orderId, input.userId, input.index);
  if (inst.status === "paid") return { kind: "already_paid" };
  if (order.status !== "active") throw new InstallmentError("order_not_active");
  const asOf = input.asOf ?? new Date();
  const amount = inst.amount + installmentPenalty(inst, asOf);
  const intent = newIntent({
    userId: input.userId,
    purpose: "installment_payment",
    refId: order.id,
    amount,
    locale: input.locale,
    idempotencyKey: `inst-intent:${order.id}:${inst.index}:${randomUUID()}`,
    installmentIndex: inst.index,
  });
  store.savePaymentIntent(intent);
  const { payUrl } = await requestGatewayPayment(intent, input.callbackUrl, `Qestino installment ${inst.index} for order ${order.id}`);
  return { kind: "redirect", payUrl, intent };
}

/**
 * Settle every unpaid installment of an order (early payoff).
 * Penalties are derived per installment as of `asOf` — only overdue
 * installments carry one; future installments get no extra charge and
 * no fee rebate (see payoffTotal in lib/orders).
 */
export function applyPayoffSettlement(order: Order, asOf: Date): { total: number; penaltyTotal: number } {
  let total = 0;
  let penaltyTotal = 0;
  for (const inst of order.schedule) {
    if (inst.status === "paid") continue;
    const result = settleInstallment(order, inst, { method: "payoff", asOf, walletDebit: false });
    total += result.total;
    penaltyTotal += result.penalty;
  }
  return { total, penaltyTotal };
}

/** Pay off a whole order early from the wallet: ONE aggregate wallet debit + per-installment settlement. */
export function payoffOrderFromWallet(input: {
  orderId: string;
  userId: string;
  asOf?: Date;
}): { order: Order; total: number; penaltyTotal: number } {
  const order = store.getOrder(input.orderId);
  if (!order || order.userId !== input.userId) throw new InstallmentError("order_not_found");
  if (order.status === "completed") throw new InstallmentError("already_completed");
  if (order.status !== "active") throw new InstallmentError("order_not_active");
  const asOf = input.asOf ?? new Date();
  const total = payoffTotal(order, asOf);
  if (getWalletBalance(input.userId) < total) throw new InstallmentError("insufficient_wallet");
  postToLedger({
    accountId: walletAccount(input.userId),
    direction: "debit",
    amount: total,
    status: "settled",
    refType: "installment",
    refId: order.id,
    idempotencyKey: `payoff:${order.id}:wallet`,
    memo: "Early payoff from wallet",
  });
  const { penaltyTotal } = applyPayoffSettlement(order, asOf);
  return { order, total, penaltyTotal };
}

/** Start a gateway payment for a full early payoff (single intent for the payoff total). */
export async function initiateOrderPayoffGateway(input: {
  orderId: string;
  userId: string;
  locale: string;
  callbackUrl: string;
  asOf?: Date;
}): Promise<{ payUrl: string; intent: PaymentIntent; total: number }> {
  const order = store.getOrder(input.orderId);
  if (!order || order.userId !== input.userId) throw new InstallmentError("order_not_found");
  if (order.status === "completed") throw new InstallmentError("already_completed");
  if (order.status !== "active") throw new InstallmentError("order_not_active");
  const asOf = input.asOf ?? new Date();
  const total = payoffTotal(order, asOf);
  const intent = newIntent({
    userId: input.userId,
    purpose: "order_payoff",
    refId: order.id,
    amount: total,
    locale: input.locale,
    idempotencyKey: `payoff-intent:${order.id}:${randomUUID()}`,
  });
  store.savePaymentIntent(intent);
  const { payUrl } = await requestGatewayPayment(intent, input.callbackUrl, `Qestino early payoff for order ${order.id}`);
  return { payUrl, intent, total };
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
