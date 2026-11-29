/**
 * DataStore — the persistence boundary for Qestino.
 *
 * Phase 1 ships an in-memory implementation. Later phases replace it with
 * a Prisma + Postgres (Neon) implementation behind this same interface,
 * so routes and UI never change when the database arrives.
 */

export type Role = "customer" | "merchant" | "admin";

export interface User {
  id: string;
  phone: string;
  role: Role;
  createdAt: Date;
}

export interface OtpRecord {
  phone: string;
  codeHash: string;
  expiresAt: number; // epoch ms
  attempts: number;
}

export interface DataStore {
  findUserByPhone(phone: string): User | undefined;
  saveOtp(record: OtpRecord): void;
  getOtp(phone: string): OtpRecord | undefined;
  deleteOtp(phone: string): void;
  /** Timestamps of recent OTP requests for a phone, for rate limiting. */
  getOtpRequestTimes(phone: string): number[];
  addOtpRequestTime(phone: string, at: number): void;
}

const DEMO_USERS: User[] = [
  { id: "u_customer", phone: "09120000001", role: "customer", createdAt: new Date(0) },
  { id: "u_merchant", phone: "09120000002", role: "merchant", createdAt: new Date(0) },
  { id: "u_admin", phone: "09120000003", role: "admin", createdAt: new Date(0) },
];

class InMemoryStore implements DataStore {
  private users = new Map<string, User>(DEMO_USERS.map((u) => [u.phone, u]));
  private otps = new Map<string, OtpRecord>();
  private otpRequests = new Map<string, number[]>();

  findUserByPhone(phone: string): User | undefined {
    return this.users.get(phone);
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
