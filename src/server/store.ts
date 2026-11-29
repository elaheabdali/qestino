/**
 * DataStore — the persistence boundary for Qestino.
 *
 * Phase 1 ships an in-memory implementation. Later phases replace it with
 * a Prisma + Postgres (Neon) implementation behind this same interface,
 * so routes and UI never change when the database arrives.
 */

import type { CreditApplication, CreditStatus } from "@/lib/credit";

export type Role = "customer" | "merchant" | "admin";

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
}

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
