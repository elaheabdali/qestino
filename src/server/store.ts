/**
 * DataStore — the persistence boundary for Qestino.
 *
 * Phase 1 ships an in-memory implementation. Later phases replace it with
 * a Prisma + Postgres (Neon) implementation behind this same interface,
 * so routes and UI never change when the database arrives.
 */

import type { CreditApplication, CreditStatus } from "@/lib/credit";
import type { LedgerEntry } from "@/lib/ledger";
import type { Order } from "@/lib/orders";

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
  active: boolean;
}

export type PaymentPurpose = "wallet_topup" | "order_downpayment" | "installment_payment" | "order_payoff";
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
  findUserByPhone(phone: string): User | undefined;
  findUserById(id: string): User | undefined;
  setUserCreditLimit(userId: string, creditLimit: number): void;
  saveOtp(record: OtpRecord): void;
  getOtp(phone: string): OtpRecord | undefined;
  deleteOtp(phone: string): void;
  /** Timestamps of recent OTP requests for a phone, for rate limiting. */
  getOtpRequestTimes(phone: string): number[];
  addOtpRequestTime(phone: string, at: number): void;
  // Credit applications (Phase 2)
  saveCreditApplication(app: CreditApplication): void;
  getCreditApplication(id: string): CreditApplication | undefined;
  getCreditApplicationByUser(userId: string): CreditApplication | undefined;
  listCreditApplications(status?: CreditStatus): CreditApplication[];
  // Catalog (Phase 3)
  listMerchants(): Merchant[];
  getMerchant(id: string): Merchant | undefined;
  listProducts(merchantId?: string): Product[];
  getProduct(id: string): Product | undefined;
  // Ledger (Phase 3) — append-only; entries are never deleted and their
  // amount/account/direction never change. Phase 5 adds ONE controlled
  // mutation: updateLedgerEntry, used only for the status transitions
  // pending → settled (settlement) and pending → refunded (refund void),
  // plus stamping settlementId.
  addLedgerEntry(entry: LedgerEntry): void;
  updateLedgerEntry(entry: LedgerEntry): void;
  listLedgerEntries(accountId?: string): LedgerEntry[];
  findLedgerByIdempotencyKey(key: string): LedgerEntry | undefined;
  // Settlements + payouts (Phase 5)
  saveSettlement(settlement: Settlement): void;
  getSettlement(id: string): Settlement | undefined;
  listSettlements(merchantId?: string): Settlement[];
  savePayoutRequest(request: PayoutRequest): void;
  getPayoutRequest(id: string): PayoutRequest | undefined;
  listPayoutRequests(merchantId?: string): PayoutRequest[];
  // Payment intents (Phase 3)
  savePaymentIntent(intent: PaymentIntent): void;
  listPaymentIntents(): PaymentIntent[];
  getPaymentIntent(id: string): PaymentIntent | undefined;
  getPaymentIntentByAuthority(authority: string): PaymentIntent | undefined;
  findPaymentIntentByIdempotencyKey(key: string): PaymentIntent | undefined;
  // Orders (Phase 3)
  saveOrder(order: Order): void;
  getOrder(id: string): Order | undefined;
  listOrdersByUser(userId: string): Order[];
  listOrders(): Order[];
}

const SEED_MERCHANTS: Merchant[] = [
  { id: "m_digitech", ownerUserId: "u_merchant", nameFa: "دیجی‌تک", nameEn: "DigiTech", category: "electronics", commissionPercent: 4 },
  { id: "m_homeplus", ownerUserId: "u_merchant2", nameFa: "خانه‌پلاس", nameEn: "HomePlus", category: "home_appliances", commissionPercent: 5 },
  { id: "m_modino", ownerUserId: "u_merchant3", nameFa: "مدینو", nameEn: "Modino", category: "fashion", commissionPercent: 6 },
];

const SEED_PRODUCTS: Product[] = [
  { id: "p_phone", merchantId: "m_digitech", nameFa: "گوشی هوشمند A۵۴", nameEn: "Smartphone A54", price: 32_500_000, icon: "smartphone", active: true },
  { id: "p_laptop", merchantId: "m_digitech", nameFa: "لپ‌تاپ ۱۴ اینچی پرو", nameEn: "Pro 14-inch Laptop", price: 58_900_000, icon: "laptop", active: true },
  { id: "p_headphones", merchantId: "m_digitech", nameFa: "هدفون بی‌سیم نویزگیر", nameEn: "Noise-Cancelling Wireless Headphones", price: 4_800_000, icon: "headphones", active: true },
  { id: "p_watch", merchantId: "m_digitech", nameFa: "ساعت هوشمند سری ۹", nameEn: "Smartwatch Series 9", price: 9_700_000, icon: "watch", active: true },
  { id: "p_fridge", merchantId: "m_homeplus", nameFa: "یخچال فریزر ۲۸ فوت", nameEn: "28ft Refrigerator Freezer", price: 74_000_000, icon: "refrigerator", active: true },
  { id: "p_washer", merchantId: "m_homeplus", nameFa: "ماشین لباسشویی ۹ کیلویی", nameEn: "9kg Washing Machine", price: 41_500_000, icon: "washing", active: true },
  { id: "p_airfryer", merchantId: "m_homeplus", nameFa: "سرخ‌کن بدون روغن ۵ لیتری", nameEn: "5L Air Fryer", price: 6_300_000, icon: "cooking", active: true },
  { id: "p_jacket", merchantId: "m_modino", nameFa: "کاپشن چرم طبیعی", nameEn: "Genuine Leather Jacket", price: 5_900_000, icon: "jacket", active: true },
  { id: "p_sneakers", merchantId: "m_modino", nameFa: "کفش رانینگ ایرزوم", nameEn: "AirZoom Running Sneakers", price: 3_850_000, icon: "footprints", active: true },
  { id: "p_handbag", merchantId: "m_modino", nameFa: "کیف دستی چرم زنانه", nameEn: "Leather Handbag", price: 2_950_000, icon: "handbag", active: true },
];

const DEMO_USERS: User[] = [
  { id: "u_customer", phone: "09120000001", role: "customer", createdAt: new Date(0) },
  { id: "u_merchant", phone: "09120000002", role: "merchant", createdAt: new Date(0) },
  { id: "u_admin", phone: "09120000003", role: "admin", createdAt: new Date(0) },
];

class InMemoryStore implements DataStore {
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

  findUserByPhone(phone: string): User | undefined {
    return this.users.get(phone);
  }
  findUserById(id: string): User | undefined {
    return this.usersById.get(id);
  }
  setUserCreditLimit(userId: string, creditLimit: number): void {
    const user = this.usersById.get(userId);
    if (user) user.creditLimit = creditLimit;
  }
  saveCreditApplication(app: CreditApplication): void {
    this.creditApplications.set(app.id, app);
    this.creditApplicationByUser.set(app.userId, app.id);
  }
  getCreditApplication(id: string): CreditApplication | undefined {
    return this.creditApplications.get(id);
  }
  getCreditApplicationByUser(userId: string): CreditApplication | undefined {
    const id = this.creditApplicationByUser.get(userId);
    return id ? this.creditApplications.get(id) : undefined;
  }
  listCreditApplications(status?: CreditStatus): CreditApplication[] {
    const all = [...this.creditApplications.values()];
    const filtered = status ? all.filter((a) => a.status === status) : all;
    // The review queue only shows applications that left the draft state,
    // unless a specific status was requested.
    const queue = status ? filtered : filtered.filter((a) => a.status !== "draft");
    return queue.sort((a, b) => (b.submittedAt ?? b.updatedAt).localeCompare(a.submittedAt ?? a.updatedAt));
  }
  listMerchants(): Merchant[] {
    return [...SEED_MERCHANTS];
  }
  getMerchant(id: string): Merchant | undefined {
    return SEED_MERCHANTS.find((m) => m.id === id);
  }
  listProducts(merchantId?: string): Product[] {
    return SEED_PRODUCTS.filter((p) => p.active && (!merchantId || p.merchantId === merchantId));
  }
  getProduct(id: string): Product | undefined {
    return SEED_PRODUCTS.find((p) => p.id === id);
  }
  addLedgerEntry(entry: LedgerEntry): void {
    this.ledgerEntries.push(entry);
  }
  updateLedgerEntry(entry: LedgerEntry): void {
    const idx = this.ledgerEntries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) this.ledgerEntries[idx] = entry;
  }
  saveSettlement(settlement: Settlement): void {
    this.settlements.set(settlement.id, settlement);
  }
  getSettlement(id: string): Settlement | undefined {
    return this.settlements.get(id);
  }
  listSettlements(merchantId?: string): Settlement[] {
    return [...this.settlements.values()]
      .filter((s) => !merchantId || s.merchantId === merchantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  savePayoutRequest(request: PayoutRequest): void {
    this.payoutRequests.set(request.id, request);
  }
  getPayoutRequest(id: string): PayoutRequest | undefined {
    return this.payoutRequests.get(id);
  }
  listPayoutRequests(merchantId?: string): PayoutRequest[] {
    return [...this.payoutRequests.values()]
      .filter((r) => !merchantId || r.merchantId === merchantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  listLedgerEntries(accountId?: string): LedgerEntry[] {
    const all = accountId ? this.ledgerEntries.filter((e) => e.accountId === accountId) : [...this.ledgerEntries];
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  findLedgerByIdempotencyKey(key: string): LedgerEntry | undefined {
    return this.ledgerEntries.find((e) => e.idempotencyKey === key);
  }
  savePaymentIntent(intent: PaymentIntent): void {
    this.paymentIntents.set(intent.id, intent);
    this.paymentIntentByAuthority.set(intent.authority, intent.id);
  }
  listPaymentIntents(): PaymentIntent[] {
    return [...this.paymentIntents.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  getPaymentIntent(id: string): PaymentIntent | undefined {
    return this.paymentIntents.get(id);
  }
  getPaymentIntentByAuthority(authority: string): PaymentIntent | undefined {
    const id = this.paymentIntentByAuthority.get(authority);
    return id ? this.paymentIntents.get(id) : undefined;
  }
  findPaymentIntentByIdempotencyKey(key: string): PaymentIntent | undefined {
    return [...this.paymentIntents.values()].find((i) => i.idempotencyKey === key);
  }
  saveOrder(order: Order): void {
    this.orders.set(order.id, order);
  }
  getOrder(id: string): Order | undefined {
    return this.orders.get(id);
  }
  listOrdersByUser(userId: string): Order[] {
    return [...this.orders.values()]
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  listOrders(): Order[] {
    return [...this.orders.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  saveOtp(record: OtpRecord): void {
    this.otps.set(record.phone, record);
  }
  getOtp(phone: string): OtpRecord | undefined {
    return this.otps.get(phone);
  }
  deleteOtp(phone: string): void {
    this.otps.delete(phone);
  }
  getOtpRequestTimes(phone: string): number[] {
    return this.otpRequests.get(phone) ?? [];
  }
  addOtpRequestTime(phone: string, at: number): void {
    const list = this.getOtpRequestTimes(phone);
    list.push(at);
    this.otpRequests.set(phone, list);
  }
}

// Singleton across hot reloads in dev.
const globalForStore = globalThis as unknown as { qestinoStore?: DataStore };
export const store: DataStore = globalForStore.qestinoStore ?? new InMemoryStore();
globalForStore.qestinoStore = store;
