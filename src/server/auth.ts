import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { store, type Role, type User } from "./store";

/**
 * Auth: OTP + HMAC-signed session cookie.
 *
 * - OTP codes are never stored in plain text (SHA-256-style HMAC hash).
 * - The session cookie is httpOnly and carries an HMAC-signed payload
 *   (userId, phone, role, expiry) — tampering invalidates the signature.
 * - Demo mode: the code is returned to the client ONLY when the operator
 *   explicitly sets DEMO_OTP=true (see .env.example). That flag must never
 *   be enabled in a real production deployment; with a real SMS provider
 *   this branch disappears and the code leaves via SMS instead.
 */

export const SESSION_COOKIE = "qestino_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 2 * 60 * 1000;
const OTP_WINDOW_MS = 10 * 60 * 1000;
const OTP_MAX_PER_WINDOW = 3;

function secret(): string {
  return process.env.AUTH_SECRET ?? "qestino-dev-secret-do-not-use-in-production";
}

function hmac(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function isDemoOtp(): boolean {
  return process.env.DEMO_OTP === "true";
}

export type RequestOtpResult =
  | { ok: true; demoCode?: string }
  | { ok: false; error: "rate_limited" | "unknown_user" };

export async function requestOtp(phone: string): Promise<RequestOtpResult> {
  const user = await store.findUserByPhone(phone);
  if (!user) return { ok: false, error: "unknown_user" };

  const now = Date.now();
  const recent = (await store.getOtpRequestTimes(phone)).filter((t) => now - t < OTP_WINDOW_MS);
  if (recent.length >= OTP_MAX_PER_WINDOW) return { ok: false, error: "rate_limited" };

  const code = String(randomInt(10000, 100000)); // 5 digits
  await store.saveOtp({ phone, codeHash: hmac(`otp:${phone}:${code}`), expiresAt: now + OTP_TTL_MS, attempts: 0 });
  await store.addOtpRequestTime(phone, now);

  return isDemoOtp() ? { ok: true, demoCode: code } : { ok: true };
}

export async function verifyOtp(phone: string, code: string): Promise<User | undefined> {
  const record = await store.getOtp(phone);
  if (!record) return undefined;
  if (Date.now() > record.expiresAt || record.attempts >= 5) {
    await store.deleteOtp(phone);
    return undefined;
  }
  record.attempts += 1;
  await store.saveOtp(record);
  if (!safeEqual(record.codeHash, hmac(`otp:${phone}:${code}`))) return undefined;
  await store.deleteOtp(phone);
  return await store.findUserByPhone(phone);
}

export interface Session {
  userId: string;
  phone: string;
  role: Role;
  exp: number;
}

export function createSessionValue(user: User): string {
  const payload: Session = {
    userId: user.id,
    phone: user.phone,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(body)}`;
}

export function parseSessionValue(value: string | undefined): Session | undefined {
  if (!value) return undefined;
  const [body, sig] = value.split(".");
  if (!body || !sig || !safeEqual(sig, hmac(body))) return undefined;
  try {
    const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Session;
    if (Date.now() > session.exp) return undefined;
    return session;
  } catch {
    return undefined;
  }
}

/** Read the current session from cookies (server components / route handlers). */
export async function getSession(): Promise<Session | undefined> {
  const jar = await cookies();
  return parseSessionValue(jar.get(SESSION_COOKIE)?.value);
}

export async function setSessionCookie(user: User): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, createSessionValue(user), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}
