/**
 * Payment provider abstraction.
 *
 * Every gateway Qestino talks to implements this one interface, so the
 * checkout/wallet services never know which gateway is behind them:
 *
 *   requestPayment → { authority, payUrl }   (send the user to payUrl)
 *   verifyPayment  → { refId, status }       (called from the callback)
 *
 * Implementations:
 *  - ZarinpalSandboxProvider — the real Zarinpal sandbox API.
 *  - MockProvider — an in-app simulated gateway for offline demos.
 *
 * Selection is by env: PAYMENT_PROVIDER=mock|zarinpal-sandbox
 * (default: mock, so the demo always works offline).
 */

export interface RequestPaymentInput {
  /** Integer Toman (providers convert to their own unit internally). */
  amount: number;
  description: string;
  callbackUrl: string;
  metadata?: Record<string, string>;
}

export interface RequestPaymentResult {
  authority: string;
  payUrl: string;
}

export interface VerifyPaymentResult {
  refId: string;
  status: "verified";
}

export interface PaymentProvider {
  readonly name: string;
  requestPayment(input: RequestPaymentInput): Promise<RequestPaymentResult>;
  verifyPayment(input: { authority: string; amount: number }): Promise<VerifyPaymentResult>;
}

/** Typed gateway failure — services branch on this, never on raw fetch errors. */
export class PaymentError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "PaymentError";
    this.code = code;
  }
}
