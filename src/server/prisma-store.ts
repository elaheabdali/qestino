/**
 * PrismaDataStore — the Postgres (Neon) implementation of DataStore
 * (Phase 7a). Same methods, same semantics as the in-memory store:
 *
 *  - Money crosses the boundary as BigInt in the DB and `number` in the
 *    domain; the conversion is exact for every realistic Toman amount
 *    (JS numbers are exact for integers up to 2^53).
 *  - Lists are sorted in JS after fetch, using the same comparators as
 *    the memory store, so ordering semantics cannot drift between the
 *    two adapters (datasets here are demo-scale; the indexes in the
 *    schema keep the fetches themselves cheap).
 *  - Ledger idempotency is enforced by the DB unique constraint on
 *    idempotencyKey. addLedgerEntry treats a unique violation on that
 *    key as an idempotent no-op (a concurrent poster won the race) —
 *    multi-instance safety comes from the constraint, not from
 *    in-process checks.
 *  - Seeding is lazy and idempotent: the first adapter call in a
 *    process checks (once, memoized) whether the users table is empty
 *    and, if so, inserts exactly the memory store's seed data.
 *    prisma/seed.ts runs the same seed function explicitly.
 */
import { Prisma } from "@prisma/client";
import type {
  CreditApplication as DbCreditApplication,
  LedgerEntry as DbLedgerEntry,
  Notification as DbNotification,
  Order as DbOrder,
  PaymentIntent as DbPaymentIntent,
  PrismaClient,
  User as DbUser,
} from "@prisma/client";
import type { CreditApplication, CreditStatus } from "@/lib/credit";
import type { LedgerEntry } from "@/lib/ledger";
import type { Order } from "@/lib/orders";
import type { MerchantSubscription, SubscriptionPlan } from "@/lib/subscriptions";
import { getPrismaClient } from "./prisma";
import { DEMO_USERS, SEED_MERCHANTS, SEED_PLANS, SEED_PRODUCTS, seedSubscriptions } from "./seed-data";
import {
  type DataStore,
  type Merchant,
  type Notification,
  type OtpRecord,
  type PaymentIntent,
  type PayoutRequest,
  type Product,
  type Settlement,
  type User,
} from "./store";

const toNum = (v: bigint | null | undefined): number | undefined => (v === null || v === undefined ? undefined : Number(v));
const toBig = (v: number): bigint => BigInt(v);

/* ------------------------------------------------------------------ */
/* Row <-> domain mapping                                              */
/* ------------------------------------------------------------------ */

function mapUser(row: DbUser): User {
  return {
    id: row.id,
    phone: row.phone,
    role: row.role as User["role"],
    creditLimit: toNum(row.creditLimit),
    createdAt: row.createdAt,
  };
}

function mapApplication(row: DbCreditApplication): CreditApplication {
  return {
    id: row.id,
    userId: row.userId,
    phone: row.phone,
    status: row.status as CreditStatus,
    currentStep: row.currentStep,
    fullName: row.fullName,
    nationalId: row.nationalId,
    birthDate: row.birthDate,
    jobType: row.jobType as CreditApplication["jobType"],
    employer: row.employer,
    monthlyIncome: Number(row.monthlyIncome),
    workExperienceYears: row.workExperienceYears,
    requestedAmount: Number(row.requestedAmount),
    documents: row.documents as unknown as CreditApplication["documents"],
    adminDecision: (row.adminDecision as unknown as CreditApplication["adminDecision"]) ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    submittedAt: row.submittedAt ?? undefined,
  };
}

function mapLedger(row: DbLedgerEntry): LedgerEntry {
  return {
    id: row.id,
    accountId: row.accountId,
    direction: row.direction as LedgerEntry["direction"],
    amount: Number(row.amount),
    status: row.status as LedgerEntry["status"],
    refType: row.refType as LedgerEntry["refType"],
    refId: row.refId,
    idempotencyKey: row.idempotencyKey,
    memo: row.memo ?? undefined,
    settlementId: row.settlementId ?? undefined,
    createdAt: row.createdAt,
  };
}

function mapOrder(row: DbOrder): Order {
  return {
    id: row.id,
    userId: row.userId,
    merchantId: row.merchantId,
    productId: row.productId,
    totalPrice: Number(row.totalPrice),
    downPayment: Number(row.downPayment),
    downPaymentPercent: row.downPaymentPercent,
    financedAmount: Number(row.financedAmount),
    fee: Number(row.fee),
    commissionPercent: row.commissionPercent ?? undefined,
    months: row.months,
    status: row.status as Order["status"],
    schedule: row.schedule as unknown as Order["schedule"],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapIntent(row: DbPaymentIntent): PaymentIntent {
  return {
    id: row.id,
    authority: row.authority,
    userId: row.userId,
    purpose: row.purpose as PaymentIntent["purpose"],
    refId: row.refId,
    installmentIndex: row.installmentIndex ?? undefined,
    planId: row.planId ?? undefined,
    changeQuote: (row.changeQuote as unknown as PaymentIntent["changeQuote"]) ?? undefined,
    amount: Number(row.amount),
    status: row.status as PaymentIntent["status"],
    idempotencyKey: row.idempotencyKey,
    gatewayRefId: row.gatewayRefId ?? undefined,
    locale: row.locale,
    provider: row.provider,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapNotification(row: DbNotification): Notification {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind as Notification["kind"],
    titleFa: row.titleFa,
    titleEn: row.titleEn,
    bodyFa: row.bodyFa,
    bodyEn: row.bodyEn,
    refId: row.refId ?? undefined,
    readAt: row.readAt ?? undefined,
    createdAt: row.createdAt,
  };
}

const byCreatedDesc = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

/**
 * Insert the demo seed (users, merchants, products, plans,
 * subscriptions) when the database is empty. Idempotent: a non-empty
 * users table means the seed already ran. Shared by the adapter's lazy
 * check and prisma/seed.ts.
 */
export async function seedPrismaDatabase(client: PrismaClient): Promise<boolean> {
  const existing = await client.user.count();
  if (existing > 0) return false;
  await client.$transaction([
    client.user.createMany({
      data: DEMO_USERS.map((u) => ({
        id: u.id,
        phone: u.phone,
        role: u.role,
        creditLimit: u.creditLimit !== undefined ? toBig(u.creditLimit) : null,
        createdAt: u.createdAt,
      })),
    }),
    client.merchant.createMany({
      data: SEED_MERCHANTS.map((m) => ({
        id: m.id,
        ownerUserId: m.ownerUserId,
        nameFa: m.nameFa,
        nameEn: m.nameEn,
        category: m.category,
        commissionPercent: m.commissionPercent,
      })),
    }),
    client.product.createMany({
      data: SEED_PRODUCTS.map((p) => ({
        id: p.id,
        merchantId: p.merchantId,
        nameFa: p.nameFa,
        nameEn: p.nameEn,
        price: toBig(p.price),
        icon: p.icon,
        imageUrl: p.imageUrl ?? null,
        active: p.active,
      })),
    }),
    client.plan.createMany({
      data: SEED_PLANS.map((p) => ({
        id: p.id,
        nameFa: p.nameFa,
        nameEn: p.nameEn,
        price: toBig(p.price),
        commissionPercent: p.commissionPercent,
        active: p.active,
      })),
    }),
    client.merchantSubscription.createMany({
      data: seedSubscriptions().map((s) => ({
        id: s.id,
        merchantId: s.merchantId,
        planId: s.planId,
        status: s.status,
        periodStart: s.periodStart,
        periodEnd: s.periodEnd,
        autoRenew: s.autoRenew,
        lastPricePaid: toBig(s.lastPricePaid),
        lastIntentId: s.lastIntentId ?? null,
      })),
    }),
  ]);
  return true;
}

/* ------------------------------------------------------------------ */
/* Adapter                                                             */
/* ------------------------------------------------------------------ */

export class PrismaDataStore implements DataStore {
  private seedCheck: Promise<void> | null = null;

  private client: PrismaClient;

  constructor(client?: PrismaClient) {
    this.client = client ?? getPrismaClient();
  }

  /** Run the empty-DB seed check once per process. */
  private ready(): Promise<void> {
    if (!this.seedCheck) {
      this.seedCheck = seedPrismaDatabase(this.client)
        .then(() => undefined)
        .catch((err) => {
          // Allow a later call to retry (e.g. seed race between two
          // instances: the loser sees unique violations; the data is
          // seeded by then, so the retry's count check passes).
          this.seedCheck = null;
          // If users exist now, the race was benign — swallow.
          return this.client.user.count().then((n) => {
            if (n === 0) throw err;
          });
        });
    }
    return this.seedCheck;
  }

  async findUserByPhone(phone: string): Promise<User | undefined> {
    await this.ready();
    const row = await this.client.user.findUnique({ where: { phone } });
    return row ? mapUser(row) : undefined;
  }
  async findUserById(id: string): Promise<User | undefined> {
    await this.ready();
    const row = await this.client.user.findUnique({ where: { id } });
    return row ? mapUser(row) : undefined;
  }
  async setUserCreditLimit(userId: string, creditLimit: number): Promise<void> {
    await this.ready();
    await this.client.user.updateMany({ where: { id: userId }, data: { creditLimit: toBig(creditLimit) } });
  }

  async saveOtp(record: OtpRecord): Promise<void> {
    await this.ready();
    await this.client.otpChallenge.upsert({
      where: { phone: record.phone },
      create: { phone: record.phone, codeHash: record.codeHash, expiresAt: toBig(record.expiresAt), attempts: record.attempts },
      update: { codeHash: record.codeHash, expiresAt: toBig(record.expiresAt), attempts: record.attempts },
    });
  }
  async getOtp(phone: string): Promise<OtpRecord | undefined> {
    await this.ready();
    const row = await this.client.otpChallenge.findUnique({ where: { phone } });
    return row ? { phone: row.phone, codeHash: row.codeHash, expiresAt: Number(row.expiresAt), attempts: row.attempts } : undefined;
  }
  async deleteOtp(phone: string): Promise<void> {
    await this.ready();
    await this.client.otpChallenge.deleteMany({ where: { phone } });
  }
  async getOtpRequestTimes(phone: string): Promise<number[]> {
    await this.ready();
    const rows = await this.client.otpRequestLog.findMany({ where: { phone }, orderBy: { at: "asc" } });
    return rows.map((r) => Number(r.at));
  }
  async addOtpRequestTime(phone: string, at: number): Promise<void> {
    await this.ready();
    await this.client.otpRequestLog.create({ data: { phone, at: toBig(at) } });
  }

  async saveCreditApplication(app: CreditApplication): Promise<void> {
    await this.ready();
    const data = {
      userId: app.userId,
      phone: app.phone,
      status: app.status,
      currentStep: app.currentStep,
      fullName: app.fullName,
      nationalId: app.nationalId,
      birthDate: app.birthDate,
      jobType: app.jobType,
      employer: app.employer,
      monthlyIncome: toBig(app.monthlyIncome),
      workExperienceYears: app.workExperienceYears,
      requestedAmount: toBig(app.requestedAmount),
      documents: app.documents as unknown as Prisma.InputJsonValue,
      adminDecision: app.adminDecision ? (app.adminDecision as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      submittedAt: app.submittedAt ?? null,
    };
    await this.client.creditApplication.upsert({ where: { id: app.id }, create: { id: app.id, ...data }, update: data });
  }
  async getCreditApplication(id: string): Promise<CreditApplication | undefined> {
    await this.ready();
    const row = await this.client.creditApplication.findUnique({ where: { id } });
    return row ? mapApplication(row) : undefined;
  }
  async getCreditApplicationByUser(userId: string): Promise<CreditApplication | undefined> {
    await this.ready();
    // Memory store tracks the latest application per user.
    const rows = await this.client.creditApplication.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } });
    return rows[0] ? mapApplication(rows[0]) : undefined;
  }
  async listCreditApplications(status?: CreditStatus): Promise<CreditApplication[]> {
    await this.ready();
    const rows = await this.client.creditApplication.findMany({ where: status ? { status } : undefined });
    const all = rows.map(mapApplication);
    const filtered = status ? all : all.filter((a) => a.status !== "draft");
    return filtered.sort((a, b) => (b.submittedAt ?? b.updatedAt).localeCompare(a.submittedAt ?? a.updatedAt));
  }

  async listMerchants(): Promise<Merchant[]> {
    await this.ready();
    const rows = await this.client.merchant.findMany();
    return rows.map((m) => ({
      id: m.id,
      ownerUserId: m.ownerUserId,
      nameFa: m.nameFa,
      nameEn: m.nameEn,
      category: m.category as Merchant["category"],
      commissionPercent: m.commissionPercent,
    }));
  }
  async getMerchant(id: string): Promise<Merchant | undefined> {
    await this.ready();
    return (await this.listMerchants()).find((m) => m.id === id);
  }
  async listProducts(merchantId?: string): Promise<Product[]> {
    await this.ready();
    const rows = await this.client.product.findMany({ where: { active: true, ...(merchantId ? { merchantId } : {}) } });
    return rows.map((p) => ({
      id: p.id,
      merchantId: p.merchantId,
      nameFa: p.nameFa,
      nameEn: p.nameEn,
      price: Number(p.price),
      icon: p.icon,
      imageUrl: p.imageUrl ?? undefined,
      active: p.active,
    }));
  }
  async getProduct(id: string): Promise<Product | undefined> {
    await this.ready();
    const row = await this.client.product.findUnique({ where: { id } });
    if (!row) return undefined;
    return { id: row.id, merchantId: row.merchantId, nameFa: row.nameFa, nameEn: row.nameEn, price: Number(row.price), icon: row.icon, imageUrl: row.imageUrl ?? undefined, active: row.active };
  }

  async addLedgerEntry(entry: LedgerEntry): Promise<void> {
    await this.ready();
    try {
      await this.client.ledgerEntry.create({
        data: {
          id: entry.id,
          accountId: entry.accountId,
          direction: entry.direction,
          amount: toBig(entry.amount),
          status: entry.status,
          refType: entry.refType,
          refId: entry.refId,
          idempotencyKey: entry.idempotencyKey,
          memo: entry.memo ?? null,
          settlementId: entry.settlementId ?? null,
          createdAt: entry.createdAt,
        },
      });
    } catch (err) {
      // Unique idempotencyKey => a concurrent poster already wrote this
      // exact entry; posting is idempotent, so this is a no-op. Any
      // other unique violation (e.g. id) is a real error.
      if ((err as { code?: string }).code === "P2002") {
        const existing = await this.client.ledgerEntry.findUnique({ where: { idempotencyKey: entry.idempotencyKey } });
        if (existing) return;
      }
      throw err;
    }
  }
  async updateLedgerEntry(entry: LedgerEntry): Promise<void> {
    await this.ready();
    await this.client.ledgerEntry.updateMany({
      where: { id: entry.id },
      data: { status: entry.status, settlementId: entry.settlementId ?? null },
    });
  }
  async listLedgerEntries(accountId?: string): Promise<LedgerEntry[]> {
    await this.ready();
    const rows = await this.client.ledgerEntry.findMany({ where: accountId ? { accountId } : undefined });
    return rows.map(mapLedger).sort(byCreatedDesc);
  }
  async findLedgerByIdempotencyKey(key: string): Promise<LedgerEntry | undefined> {
    await this.ready();
    const row = await this.client.ledgerEntry.findUnique({ where: { idempotencyKey: key } });
    return row ? mapLedger(row) : undefined;
  }

  async saveSettlement(settlement: Settlement): Promise<void> {
    await this.ready();
    const data = {
      merchantId: settlement.merchantId,
      entryIds: settlement.entryIds as unknown as Prisma.InputJsonValue,
      totalAmount: toBig(settlement.totalAmount),
      createdBy: settlement.createdBy,
      createdAt: settlement.createdAt,
    };
    await this.client.settlementBatch.upsert({ where: { id: settlement.id }, create: { id: settlement.id, ...data }, update: data });
  }
  async getSettlement(id: string): Promise<Settlement | undefined> {
    await this.ready();
    const row = await this.client.settlementBatch.findUnique({ where: { id } });
    return row
      ? { id: row.id, merchantId: row.merchantId, entryIds: row.entryIds as unknown as string[], totalAmount: Number(row.totalAmount), createdBy: row.createdBy, createdAt: row.createdAt }
      : undefined;
  }
  async listSettlements(merchantId?: string): Promise<Settlement[]> {
    await this.ready();
    const rows = await this.client.settlementBatch.findMany({ where: merchantId ? { merchantId } : undefined });
    return rows
      .map((row) => ({ id: row.id, merchantId: row.merchantId, entryIds: row.entryIds as unknown as string[], totalAmount: Number(row.totalAmount), createdBy: row.createdBy, createdAt: row.createdAt }))
      .sort(byCreatedDesc);
  }

  async savePayoutRequest(request: PayoutRequest): Promise<void> {
    await this.ready();
    const data = {
      merchantId: request.merchantId,
      amount: toBig(request.amount),
      status: request.status,
      decidedBy: request.decidedBy ?? null,
      decidedAt: request.decidedAt ?? null,
      note: request.note ?? null,
      createdAt: request.createdAt,
    };
    await this.client.payoutRequest.upsert({ where: { id: request.id }, create: { id: request.id, ...data }, update: data });
  }
  async getPayoutRequest(id: string): Promise<PayoutRequest | undefined> {
    await this.ready();
    const row = await this.client.payoutRequest.findUnique({ where: { id } });
    return row
      ? { id: row.id, merchantId: row.merchantId, amount: Number(row.amount), status: row.status as PayoutRequest["status"], decidedBy: row.decidedBy ?? undefined, decidedAt: row.decidedAt ?? undefined, note: row.note ?? undefined, createdAt: row.createdAt }
      : undefined;
  }
  async listPayoutRequests(merchantId?: string): Promise<PayoutRequest[]> {
    await this.ready();
    const rows = await this.client.payoutRequest.findMany({ where: merchantId ? { merchantId } : undefined });
    return rows
      .map((row) => ({ id: row.id, merchantId: row.merchantId, amount: Number(row.amount), status: row.status as PayoutRequest["status"], decidedBy: row.decidedBy ?? undefined, decidedAt: row.decidedAt ?? undefined, note: row.note ?? undefined, createdAt: row.createdAt }))
      .sort(byCreatedDesc);
  }

  async savePaymentIntent(intent: PaymentIntent): Promise<void> {
    await this.ready();
    const data = {
      authority: intent.authority,
      userId: intent.userId,
      purpose: intent.purpose,
      refId: intent.refId,
      installmentIndex: intent.installmentIndex ?? null,
      planId: intent.planId ?? null,
      changeQuote: intent.changeQuote ? (intent.changeQuote as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      amount: toBig(intent.amount),
      status: intent.status,
      idempotencyKey: intent.idempotencyKey,
      gatewayRefId: intent.gatewayRefId ?? null,
      locale: intent.locale,
      provider: intent.provider,
      createdAt: intent.createdAt,
      updatedAt: intent.updatedAt,
    };
    await this.client.paymentIntent.upsert({ where: { id: intent.id }, create: { id: intent.id, ...data }, update: data });
  }
  async listPaymentIntents(): Promise<PaymentIntent[]> {
    await this.ready();
    const rows = await this.client.paymentIntent.findMany();
    return rows.map(mapIntent).sort(byCreatedDesc);
  }
  async getPaymentIntent(id: string): Promise<PaymentIntent | undefined> {
    await this.ready();
    const row = await this.client.paymentIntent.findUnique({ where: { id } });
    return row ? mapIntent(row) : undefined;
  }
  async getPaymentIntentByAuthority(authority: string): Promise<PaymentIntent | undefined> {
    await this.ready();
    const row = await this.client.paymentIntent.findUnique({ where: { authority } });
    return row ? mapIntent(row) : undefined;
  }
  async findPaymentIntentByIdempotencyKey(key: string): Promise<PaymentIntent | undefined> {
    await this.ready();
    const row = await this.client.paymentIntent.findUnique({ where: { idempotencyKey: key } });
    return row ? mapIntent(row) : undefined;
  }

  async saveOrder(order: Order): Promise<void> {
    await this.ready();
    const data = {
      userId: order.userId,
      merchantId: order.merchantId,
      productId: order.productId,
      totalPrice: toBig(order.totalPrice),
      downPayment: toBig(order.downPayment),
      downPaymentPercent: order.downPaymentPercent,
      financedAmount: toBig(order.financedAmount),
      fee: toBig(order.fee),
      commissionPercent: order.commissionPercent ?? null,
      months: order.months,
      status: order.status,
      schedule: order.schedule as unknown as Prisma.InputJsonValue,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
    await this.client.order.upsert({ where: { id: order.id }, create: { id: order.id, ...data }, update: data });
  }
  async getOrder(id: string): Promise<Order | undefined> {
    await this.ready();
    const row = await this.client.order.findUnique({ where: { id } });
    return row ? mapOrder(row) : undefined;
  }
  async listOrdersByUser(userId: string): Promise<Order[]> {
    await this.ready();
    const rows = await this.client.order.findMany({ where: { userId } });
    return rows.map(mapOrder).sort(byCreatedDesc);
  }
  async listOrders(): Promise<Order[]> {
    await this.ready();
    const rows = await this.client.order.findMany();
    return rows.map(mapOrder).sort(byCreatedDesc);
  }

  async listPlans(): Promise<SubscriptionPlan[]> {
    await this.ready();
    const rows = await this.client.plan.findMany();
    return rows.map((p) => ({ id: p.id, nameFa: p.nameFa, nameEn: p.nameEn, price: Number(p.price), commissionPercent: p.commissionPercent, active: p.active }));
  }
  async getPlan(id: string): Promise<SubscriptionPlan | undefined> {
    await this.ready();
    return (await this.listPlans()).find((p) => p.id === id);
  }
  async savePlan(plan: SubscriptionPlan): Promise<void> {
    await this.ready();
    const data = { nameFa: plan.nameFa, nameEn: plan.nameEn, price: toBig(plan.price), commissionPercent: plan.commissionPercent, active: plan.active };
    await this.client.plan.upsert({ where: { id: plan.id }, create: { id: plan.id, ...data }, update: data });
  }

  async getSubscription(merchantId: string): Promise<MerchantSubscription | undefined> {
    await this.ready();
    const row = await this.client.merchantSubscription.findUnique({ where: { merchantId } });
    return row
      ? { id: row.id, merchantId: row.merchantId, planId: row.planId, status: row.status as MerchantSubscription["status"], periodStart: row.periodStart, periodEnd: row.periodEnd, autoRenew: row.autoRenew, lastPricePaid: Number(row.lastPricePaid), lastIntentId: row.lastIntentId ?? undefined }
      : undefined;
  }
  async saveSubscription(sub: MerchantSubscription): Promise<void> {
    await this.ready();
    const data = {
      merchantId: sub.merchantId,
      planId: sub.planId,
      status: sub.status,
      periodStart: sub.periodStart,
      periodEnd: sub.periodEnd,
      autoRenew: sub.autoRenew,
      lastPricePaid: toBig(sub.lastPricePaid),
      lastIntentId: sub.lastIntentId ?? null,
    };
    await this.client.merchantSubscription.upsert({ where: { id: sub.id }, create: { id: sub.id, ...data }, update: data });
  }
  async listSubscriptions(): Promise<MerchantSubscription[]> {
    await this.ready();
    const rows = await this.client.merchantSubscription.findMany();
    return rows.map((row) => ({
      id: row.id,
      merchantId: row.merchantId,
      planId: row.planId,
      status: row.status as MerchantSubscription["status"],
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      autoRenew: row.autoRenew,
      lastPricePaid: Number(row.lastPricePaid),
      lastIntentId: row.lastIntentId ?? undefined,
    }));
  }

  async addNotification(notification: Notification): Promise<void> {
    await this.ready();
    await this.client.notification.upsert({
      where: { id: notification.id },
      create: {
        id: notification.id,
        userId: notification.userId,
        kind: notification.kind,
        titleFa: notification.titleFa,
        titleEn: notification.titleEn,
        bodyFa: notification.bodyFa,
        bodyEn: notification.bodyEn,
        refId: notification.refId ?? null,
        readAt: notification.readAt ?? null,
        createdAt: notification.createdAt,
      },
      update: { readAt: notification.readAt ?? null },
    });
  }
  async listNotifications(userId: string): Promise<Notification[]> {
    await this.ready();
    const rows = await this.client.notification.findMany({ where: { userId } });
    return rows.map(mapNotification).sort(byCreatedDesc);
  }
  async markNotificationsRead(userId: string, id?: string): Promise<number> {
    await this.ready();
    const result = await this.client.notification.updateMany({
      where: { userId, readAt: null, ...(id ? { id } : {}) },
      data: { readAt: new Date().toISOString() },
    });
    return result.count;
  }
  async countUnreadNotifications(userId: string): Promise<number> {
    await this.ready();
    return this.client.notification.count({ where: { userId, readAt: null } });
  }
}
