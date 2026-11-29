import { toJalaali } from "jalaali-js";
import { assertMoney } from "./money";

/**
 * Installment engine — pure functions, no I/O, heavily unit-tested.
 *
 * Fee model (simple and documented, so it can be defended in an interview):
 *   downPayment   = round(principal * downPaymentPercent / 100)
 *   financedBase  = principal - downPayment
 *   serviceFee    = round(financedBase * feeRatePerMonth * months)
 *   financedTotal = financedBase + serviceFee
 * The financed total is split into `months` equal payments using integer
 * division; the LAST installment absorbs the rounding remainder, so:
 *   sum(installments) === financedTotal        (exact, always)
 *
 * Late penalty model:
 *   penalty = floor(installmentAmount * dailyPenaltyRate * daysLate)
 *   capped at the installment amount itself (penalty never exceeds principal part).
 */

export interface ScheduleInput {
  /** Total purchase price, integer Toman. */
  principal: number;
  /** 0–90. Paid up front, not financed. */
  downPaymentPercent: number;
  /** Number of monthly installments, 1–24. */
  months: number;
  /** Service fee per month, as a fraction of the financed base. Default 0.02 (2%/month). */
  feeRatePerMonth?: number;
  /** First due date is one month after this date. Defaults to now. */
  startDate?: Date;
}

export interface Installment {
  index: number; // 1-based
  amount: number; // integer Toman
  dueDate: Date;
}

export interface Schedule {
  principal: number;
  downPayment: number;
  financedBase: number;
  serviceFee: number;
  financedTotal: number;
  months: number;
  installments: Installment[];
}

export const DEFAULT_FEE_RATE_PER_MONTH = 0.02;
export const DEFAULT_DAILY_PENALTY_RATE = 0.001; // 0.1% of the installment per day late

function addMonths(date: Date, months: number): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()));
  return d;
}

export function buildSchedule(input: ScheduleInput): Schedule {
  const { principal, downPaymentPercent, months } = input;
  const feeRatePerMonth = input.feeRatePerMonth ?? DEFAULT_FEE_RATE_PER_MONTH;
  const startDate = input.startDate ?? new Date();

  assertMoney(principal, "principal");
  if (principal === 0) throw new RangeError("principal must be greater than zero");
  if (!Number.isInteger(months) || months < 1 || months > 24) {
    throw new RangeError(`months must be an integer between 1 and 24, got: ${months}`);
  }
  if (!Number.isFinite(downPaymentPercent) || downPaymentPercent < 0 || downPaymentPercent > 90) {
    throw new RangeError(`downPaymentPercent must be between 0 and 90, got: ${downPaymentPercent}`);
  }
  if (!Number.isFinite(feeRatePerMonth) || feeRatePerMonth < 0 || feeRatePerMonth > 0.2) {
    throw new RangeError(`feeRatePerMonth must be between 0 and 0.2, got: ${feeRatePerMonth}`);
  }

  const downPayment = Math.round((principal * downPaymentPercent) / 100);
  const financedBase = principal - downPayment;
  const serviceFee = Math.round(financedBase * feeRatePerMonth * months);
  const financedTotal = financedBase + serviceFee;

  const base = Math.floor(financedTotal / months);
  const installments: Installment[] = Array.from({ length: months }, (_, i) => {
    const isLast = i === months - 1;
    const amount = isLast ? financedTotal - base * (months - 1) : base;
    return { index: i + 1, amount, dueDate: addMonths(startDate, i + 1) };
  });

  return { principal, downPayment, financedBase, serviceFee, financedTotal, months, installments };
}

export interface PenaltyInput {
  dueDate: Date;
  /** When it was paid — or "today" (asOf) when estimating an unpaid installment. */
  paidDate: Date;
  installmentAmount: number;
  /** Fraction of the installment charged per day late. Default 0.001. */
  dailyPenaltyRate?: number;
}

const DAY_MS = 86_400_000;

function wholeDaysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.floor((b - a) / DAY_MS);
}

/** Late penalty in integer Toman. 0 when paid on time; capped at the installment amount. */
export function latePenalty(input: PenaltyInput): number {
  assertMoney(input.installmentAmount, "installmentAmount");
  const rate = input.dailyPenaltyRate ?? DEFAULT_DAILY_PENALTY_RATE;
  if (!Number.isFinite(rate) || rate < 0) {
    throw new RangeError(`dailyPenaltyRate must be a non-negative number, got: ${rate}`);
  }
  const daysLate = wholeDaysBetween(input.dueDate, input.paidDate);
  if (daysLate <= 0) return 0;
  const raw = Math.floor(input.installmentAmount * rate * daysLate);
  return Math.min(raw, input.installmentAmount);
}

/** Format a Date as a Jalali (Persian calendar) string, e.g. 1404/09/08. */
export function formatJalali(date: Date): string {
  const { jy, jm, jd } = toJalaali(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${jy}/${pad(jm)}/${pad(jd)}`;
}

/** Locale-aware due-date display: Jalali for fa, Gregorian ISO-style for en. */
export function formatDueDate(date: Date, locale: "fa" | "en"): string {
  if (locale === "fa") return formatJalali(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
