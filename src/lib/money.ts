/**
 * Money helpers.
 *
 * Rule #1 of Qestino: money is ALWAYS an integer number of Toman.
 * Floating point is never used to store or total money — fees and
 * penalties are computed, rounded to an integer exactly once, and
 * every schedule must sum back to its financed total (see installments.ts).
 */

export type MoneyLocale = "fa" | "en";

/** Assert a value is a valid amount of money: a safe, non-negative integer (Toman). */
export function assertMoney(value: number, field = "amount"): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${field} must be an integer number of Toman, got: ${value}`);
  }
  if (value < 0) {
    throw new RangeError(`${field} must not be negative, got: ${value}`);
  }
  return value;
}

/**
 * Format an integer Toman amount for display.
 * - fa: Persian digits, thousands separators, suffix «تومان»
 * - en: Latin digits, thousands separators, suffix "Toman"
 */
export function formatMoney(amount: number, locale: MoneyLocale): string {
  assertMoney(amount);
  if (locale === "fa") {
    return `${amount.toLocaleString("fa-IR")} تومان`;
  }
  return `${amount.toLocaleString("en-US")} Toman`;
}

/** Parse a user-typed digit string (Latin or Persian digits) into a number, or NaN. */
export function parseDigits(input: string): number {
  const normalized = input
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[,\s٬]/g, "");
  return normalized === "" ? NaN : Number(normalized);
}
