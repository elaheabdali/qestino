import { MockProvider } from "./mock";
import type { PaymentProvider } from "./provider";
import { ZarinpalSandboxProvider } from "./zarinpal";

export { PaymentError, type PaymentProvider } from "./provider";
export { MockProvider } from "./mock";
export { ZarinpalSandboxProvider } from "./zarinpal";

/**
 * The active provider, selected by PAYMENT_PROVIDER env:
 *   "zarinpal-sandbox" → real Zarinpal sandbox API
 *   anything else      → in-app mock gateway (default; demo always works offline)
 * Singleton via globalThis so the mock provider's outcome map survives
 * hot reloads and is shared between the pay page, decision route and callback.
 */
const globalForPayments = globalThis as unknown as { qestinoPaymentProvider?: PaymentProvider };

export function getPaymentProvider(): PaymentProvider {
  if (!globalForPayments.qestinoPaymentProvider) {
    globalForPayments.qestinoPaymentProvider =
      process.env.PAYMENT_PROVIDER === "zarinpal-sandbox" ? new ZarinpalSandboxProvider() : new MockProvider();
  }
  return globalForPayments.qestinoPaymentProvider;
}

/** Test/demo helper: swap the active provider (used by the unit tests). */
export function setPaymentProvider(provider: PaymentProvider): void {
  globalForPayments.qestinoPaymentProvider = provider;
}
