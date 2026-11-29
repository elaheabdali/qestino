/**
 * DataStore — the persistence boundary for Qestino.
 *
 * Two implementations behind this one async interface:
 *  - InMemoryStore (below): the original Phase 1 store. Used by the
 *    unit tests and by any run without DATABASE_URL.
 *  - PrismaDataStore (src/server/prisma-store.ts): Postgres (Neon) via
 *    Prisma, selected automatically when DATABASE_URL is set.
 *
 * Phase 7a made the interface async — Prisma cannot answer
 * synchronously, and a sync facade over an async database would have
 * to fake the guarantees (idempotency, durability) the interface
 * exists to provide. Method set and semantics are unchanged from the
 * sync era; call sites simply await.
 */

import type { CreditApplication, CreditStatus } from "@/lib/credit";
import type { LedgerEntry } from "@/lib/ledger";
import type { Order } from "@/lib/orders";
import type { MerchantSubscription, SubscriptionPlan } from "@/lib/subscriptions";

export type Role = "customer" | "merchant" | "admin";

/* ------------------------------------------------------------------ */
/* Phase 3: merchants, catalog, ledger, payment intents, orders        */
/* ------------------------------------------------------------------ */

export type ProductCategory = "electronics" | "home_appliances" | "fashion";

export interface Merchant {
  id: string;
  ownerUserId: string;
  nameFa: string;
  nameEn: string;
  category: ProductCategory;
  commissionPercent: number;
}

export interface Product {
  id: string;
  merchantId: string;
  nameFa: string;
  nameEn: string;
  price: number; // integer Toman
  /** Lucide icon key used by the shop tiles (see components/ProductTile). */
  icon: string;
  /**
   * Real product photo (Unsplash, curl-verified — Phase 8). Optional:
   * products without one (or whose image fails to load) fall back to the
   * designed icon tile; see components/ProductImage.
   */
  imageUrl?: string;
  active: boolean;
}

export type PaymentPurpose =
  | "wallet_topup"
  | "order_downpayment"
  | "installment_payment"
  | "order_payoff"
  | "subscription_purchase"
  | "subscription_change";
export type PaymentIntentStatus = "initiated" | "verified" | "failed" | "cancelled";

export interface PaymentIntent {
  id: string;
  /** Gateway authority (Zarinpal) or mock authority — the callback lookup key. */
  authority: string;
  userId: string;
  purpose: PaymentPurpose;
  /** wallet_topup: the intent id itself; all order purposes: the order id. */
  refId: string;
  /** installment_payment only: which installment of the order this intent pays. */
  installmentIndex?: number;
  /** subscription_purchase / subscription_change only: the target plan, and the merchant (in refId). */
  planId?: string;
  /** subscription_change only: the pro-rated quote captured at initiation — the callback applies exactly this. */
  changeQuote?: { unusedCredit: number; charge: number; excessCredit: number };
  amount: number; // integer Toman
  status: PaymentIntentStatus;
  idempotencyKey: string;
  /** Reference id returned by the gateway on successful verify. */
  gatewayRefId?: string;
  /** Locale the user was browsing in — the callback redirects back to it. */
  locale: string;
  provider: string;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

/* ------------------------------------------------------------------ */
/* Phase 5: settlements + payout requests                              */
/* ------------------------------------------------------------------ */

export interface Settlement {
  id: string;
  merchantId: string;
  /** Ledger entry ids flipped pending → settled by this batch. */
  entryIds: string[];
  totalAmount: number; // integer Toman
  createdBy: string; // admin user id
  createdAt: string; // ISO timestamp
}

export type PayoutStatus = "pending" | "approved" | "rejected";

export interface PayoutRequest {
  id: string;
  merchantId: string;
  amount: number; // integer Toman
  status: PayoutStatus;
  decidedBy?: string; // admin user id
  decidedAt?: string; // ISO timestamp
  note?: string;
  createdAt: string; // ISO timestamp
}

/* ------------------------------------------------------------------ */
/* Phase 6: notifications                                              */
/* ------------------------------------------------------------------ */

export type NotificationKind =
  | "credit_approved"
  | "credit_rejected"
  | "order_created"
  | "settlement_created"
  | "payout_approved"
  | "payout_rejected"
  | "subscription_renewed"
  | "subscription_expired"
  | "refund_executed";

/**
 * A persisted notification — the source of truth for the bell UI.
 * Titles/bodies are stored bilingually (structured payload) because a
 * notification is data created by server flows, not UI copy: the
 * reader's locale is only known when it is read, not when it is sent.
 * The SSE stream is only a live hint on top of these records.
 */
export interface Notification {
  id: string;
  userId: string;
  kind: NotificationKind;
  titleFa: string;
  titleEn: string;
  bodyFa: string;
  bodyEn: string;
  /** Id of the domain object the notification is about (order, batch, …). */
  refId?: string;
  readAt?: string; // ISO timestamp
  createdAt: string; // ISO timestamp
}

export interface User {
  id: string;
  phone: string;
  role: Role;
  createdAt: Date;
  /** Approved BNPL credit limit, integer Toman. Set by an admin decision (Phase 2). */
  creditLimit?: number;
}

export interface OtpRecord {
  phone: string;
  codeHash: string;
  expiresAt: number; // epoch ms
  attempts: number;
}

export interface DataStore {
  findUserByPhone(phone: string): Promise<User | undefined>;
  findUserById(id: string): Promise<User | undefined>;
  setUserCreditLimit(userId: string, creditLimit: number): Promise<void>;
  saveOtp(record: OtpRecord): Promise<void>;
  getOtp(phone: string): Promise<OtpRecord | undefined>;
  deleteOtp(phone: string): Promise<void>;
  /** Timestamps of recent OTP requests for a phone, for rate limiting. */
  getOtpRequestTimes(phone: string): Promise<number[]>;
  addOtpRequestTime(phone: string, at: number): Promise<void>;
  // Credit applications (Phase 2)
  saveCreditApplication(app: CreditApplication): Promise<void>;
  getCreditApplication(id: string): Promise<CreditApplication | undefined>;
  getCreditApplicationByUser(userId: string): Promise<CreditApplication | undefined>;
  listCreditApplications(status?: CreditStatus): Promise<CreditApplication[]>;
  // Catalog (Phase 3)
  listMerchants(): Promise<Merchant[]>;
  getMerchant(id: string): Promise<Merchant | undefined>;
  listProducts(merchantId?: string): Promise<Product[]>;
  getProduct(id: string): Promise<Product | undefined>;
  // Ledger (Phase 3) — append-only; entries are never deleted and their
  // amount/account/direction never change. Phase 5 adds ONE controlled
  // mutation: updateLedgerEntry, used only for the status transitions
  // pending → settled (settlement) and pending → refunded (refund void),
  // plus stamping settlementId.
  addLedgerEntry(entry: LedgerEntry): Promise<void>;
  updateLedgerEntry(entry: LedgerEntry): Promise<void>;
  listLedgerEntries(accountId?: string): Promise<LedgerEntry[]>;
  findLedgerByIdempotencyKey(key: string): Promise<LedgerEntry | undefined>;
  // Settlements + payouts (Phase 5)
  saveSettlement(settlement: Settlement): Promise<void>;
  getSettlement(id: string): Promise<Settlement | undefined>;
  listSettlements(merchantId?: string): Promise<Settlement[]>;
  savePayoutRequest(request: PayoutRequest): Promise<void>;
  getPayoutRequest(id: string): Promise<PayoutRequest | undefined>;
  listPayoutRequests(merchantId?: string): Promise<PayoutRequest[]>;
  // Payment intents (Phase 3)
  savePaymentIntent(intent: PaymentIntent): Promise<void>;
  listPaymentIntents(): Promise<PaymentIntent[]>;
  getPaymentIntent(id: string): Promise<PaymentIntent | undefined>;
  getPaymentIntentByAuthority(authority: string): Promise<PaymentIntent | undefined>;
  findPaymentIntentByIdempotencyKey(key: string): Promise<PaymentIntent | undefined>;
  // Orders (Phase 3)
  saveOrder(order: Order): Promise<void>;
  getOrder(id: string): Promise<Order | undefined>;
  listOrdersByUser(userId: string): Promise<Order[]>;
  listOrders(): Promise<Order[]>;
  // Subscription plans + merchant subscriptions (Phase 6)
  listPlans(): Promise<SubscriptionPlan[]>;
  getPlan(id: string): Promise<SubscriptionPlan | undefined>;
  savePlan(plan: SubscriptionPlan): Promise<void>;
  getSubscription(merchantId: string): Promise<MerchantSubscription | undefined>;
  saveSubscription(sub: MerchantSubscription): Promise<void>;
  listSubscriptions(): Promise<MerchantSubscription[]>;
  // Notifications (Phase 6)
  addNotification(notification: Notification): Promise<void>;
  listNotifications(userId: string): Promise<Notification[]>;
  /** Mark one notification (by id) or all of the user's as read. Returns how many were newly marked. */
  markNotificationsRead(userId: string, id?: string): Promise<number>;
  countUnreadNotifications(userId: string): Promise<number>;
}

export { DEMO_USERS, SEED_MERCHANTS, SEED_PLANS, SEED_PRODUCTS, seedSubscriptions } from "./seed-data";
import { DEMO_USERS, SEED_MERCHANTS, SEED_PLANS, SEED_PRODUCTS, seedSubscriptions } from "./seed-data";

export class InMemoryStore implements DataStore {
  private users = new Map<string, User>(DEMO_USERS.map((u) => [u.phone, u]));
  private usersById = new Map<string, User>(DEMO_USERS.map((u) => [u.id, u]));
  private otps = new Map<string, OtpRecord>();
  private otpRequests = new Map<string, number[]>();
  private creditApplications = new Map<string, CreditApplication>();
  private creditApplicationByUser = new Map<string, string>(); // userId -> application id
  private ledgerEntries: LedgerEntry[] = [];
  private settlements = new Map<string, Settlement>();
  private payoutRequests = new Map<string, PayoutRequest>();
  private paymentIntents = new Map<string, PaymentIntent>();
  private paymentIntentByAuthority = new Map<string, string>(); // authority -> intent id
  private orders = new Map<string, Order>();
  private plans = new Map<string, SubscriptionPlan>(SEED_PLANS.map((p) => [p.id, { ...p }]));
  private subscriptions = new Map<string, MerchantSubscription>(seedSubscriptions().map((s) => [s.merchantId, s]));
  private notifications: Notification[] = [];

  async findUserByPhone(phone: string): Promise<User | undefined> {
    return this.users.get(phone);
  }
  async findUserById(id: string): Promise<User | undefined> {
    return this.usersById.get(id);
  }
  async setUserCreditLimit(userId: string, creditLimit: number): Promise<void> {
    const user = this.usersById.get(userId);
    if (user) user.creditLimit = creditLimit;
  }
  async saveCreditApplication(app: CreditApplication): Promise<void> {
    this.creditApplications.set(app.id, app);
    this.creditApplicationByUser.set(app.userId, app.id);
  }
  async getCreditApplication(id: string): Promise<CreditApplication | undefined> {
    return this.creditApplications.get(id);
  }
  async getCreditApplicationByUser(userId: string): Promise<CreditApplication | undefined> {
    const id = this.creditApplicationByUser.get(userId);
    return id ? this.creditApplications.get(id) : undefined;
  }
  async listCreditApplications(status?: CreditStatus): Promise<CreditApplication[]> {
    const all = [...this.creditApplications.values()];
    const filtered = status ? all.filter((a) => a.status === status) : all;
    // The review queue only shows applications that left the draft state,
    // unless a specific status was requested.
    const queue = status ? filtered : filtered.filter((a) => a.status !== "draft");
    return queue.sort((a, b) => (b.submittedAt ?? b.updatedAt).localeCompare(a.submittedAt ?? a.updatedAt));
  }
  async listMerchants(): Promise<Merchant[]> {
    return [...SEED_MERCHANTS];
  }
  async getMerchant(id: string): Promise<Merchant | undefined> {
    return SEED_MERCHANTS.find((m) => m.id === id);
  }
  async listProducts(merchantId?: string): Promise<Product[]> {
    return SEED_PRODUCTS.filter((p) => p.active && (!merchantId || p.merchantId === merchantId));
  }
  async getProduct(id: string): Promise<Product | undefined> {
    return SEED_PRODUCTS.find((p) => p.id === id);
  }
  async addLedgerEntry(entry: LedgerEntry): Promise<void> {
    this.ledgerEntries.push(entry);
  }
  async updateLedgerEntry(entry: LedgerEntry): Promise<void> {
    const idx = this.ledgerEntries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) this.ledgerEntries[idx] = entry;
  }
  async saveSettlement(settlement: Settlement): Promise<void> {
    this.settlements.set(settlement.id, settlement);
  }
  async getSettlement(id: string): Promise<Settlement | undefined> {
    return this.settlements.get(id);
  }
  async listSettlements(merchantId?: string): Promise<Settlement[]> {
    return [...this.settlements.values()]
      .filter((s) => !merchantId || s.merchantId === merchantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async savePayoutRequest(request: PayoutRequest): Promise<void> {
    this.payoutRequests.set(request.id, request);
  }
  async getPayoutRequest(id: string): Promise<PayoutRequest | undefined> {
    return this.payoutRequests.get(id);
  }
  async listPayoutRequests(merchantId?: string): Promise<PayoutRequest[]> {
    return [...this.payoutRequests.values()]
      .filter((r) => !merchantId || r.merchantId === merchantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async listLedgerEntries(accountId?: string): Promise<LedgerEntry[]> {
    const all = accountId ? this.ledgerEntries.filter((e) => e.accountId === accountId) : [...this.ledgerEntries];
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async findLedgerByIdempotencyKey(key: string): Promise<LedgerEntry | undefined> {
    return this.ledgerEntries.find((e) => e.idempotencyKey === key);
  }
  async savePaymentIntent(intent: PaymentIntent): Promise<void> {
    this.paymentIntents.set(intent.id, intent);
    this.paymentIntentByAuthority.set(intent.authority, intent.id);
  }
  async listPaymentIntents(): Promise<PaymentIntent[]> {
    return [...this.paymentIntents.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async getPaymentIntent(id: string): Promise<PaymentIntent | undefined> {
    return this.paymentIntents.get(id);
  }
  async getPaymentIntentByAuthority(authority: string): Promise<PaymentIntent | undefined> {
    const id = this.paymentIntentByAuthority.get(authority);
    return id ? this.paymentIntents.get(id) : undefined;
  }
  async findPaymentIntentByIdempotencyKey(key: string): Promise<PaymentIntent | undefined> {
    return [...this.paymentIntents.values()].find((i) => i.idempotencyKey === key);
  }
  async saveOrder(order: Order): Promise<void> {
    this.orders.set(order.id, order);
  }
  async getOrder(id: string): Promise<Order | undefined> {
    return this.orders.get(id);
  }
  async listOrdersByUser(userId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async listOrders(): Promise<Order[]> {
    return [...this.orders.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async listPlans(): Promise<SubscriptionPlan[]> {
    return [...this.plans.values()].map((p) => ({ ...p }));
  }
  async getPlan(id: string): Promise<SubscriptionPlan | undefined> {
    const plan = this.plans.get(id);
    return plan ? { ...plan } : undefined;
  }
  async savePlan(plan: SubscriptionPlan): Promise<void> {
    this.plans.set(plan.id, { ...plan });
  }
  async getSubscription(merchantId: string): Promise<MerchantSubscription | undefined> {
    const sub = this.subscriptions.get(merchantId);
    return sub ? { ...sub } : undefined;
  }
  async saveSubscription(sub: MerchantSubscription): Promise<void> {
    this.subscriptions.set(sub.merchantId, { ...sub });
  }
  async listSubscriptions(): Promise<MerchantSubscription[]> {
    return [...this.subscriptions.values()].map((s) => ({ ...s }));
  }
  async addNotification(notification: Notification): Promise<void> {
    this.notifications.push(notification);
  }
  async listNotifications(userId: string): Promise<Notification[]> {
    return this.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((n) => ({ ...n }));
  }
  async markNotificationsRead(userId: string, id?: string): Promise<number> {
    let marked = 0;
    const at = new Date().toISOString();
    for (const n of this.notifications) {
      if (n.userId !== userId || n.readAt) continue;
      if (id && n.id !== id) continue;
      n.readAt = at;
      marked++;
    }
    return marked;
  }
  async countUnreadNotifications(userId: string): Promise<number> {
    return this.notifications.filter((n) => n.userId === userId && !n.readAt).length;
  }
  async saveOtp(record: OtpRecord): Promise<void> {
    this.otps.set(record.phone, record);
  }
  async getOtp(phone: string): Promise<OtpRecord | undefined> {
    return this.otps.get(phone);
  }
  async deleteOtp(phone: string): Promise<void> {
    this.otps.delete(phone);
  }
  async getOtpRequestTimes(phone: string): Promise<number[]> {
    return this.otpRequests.get(phone) ?? [];
  }
  async addOtpRequestTime(phone: string, at: number): Promise<void> {
    const list = await this.getOtpRequestTimes(phone);
    list.push(at);
    this.otpRequests.set(phone, list);
  }
}

/**
 * Store selection: Postgres (Prisma) when DATABASE_URL is set to a
 * non-empty value, in-memory otherwise (tests, offline demo). The
 * Prisma adapter is imported lazily so memory-mode runs — including
 * the whole unit-test suite — never load Prisma at all.
 */
function createStore(): DataStore {
  if (process.env.DATABASE_URL?.trim()) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaDataStore } = require("./prisma-store") as typeof import("./prisma-store");
    return new PrismaDataStore();
  }
  return new InMemoryStore();
}

// Singleton across hot reloads in dev.
const globalForStore = globalThis as unknown as { qestinoStore?: DataStore };
export const store: DataStore = globalForStore.qestinoStore ?? createStore();
globalForStore.qestinoStore = store;
