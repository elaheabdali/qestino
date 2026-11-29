import { PaymentError, type PaymentProvider, type RequestPaymentInput, type RequestPaymentResult, type VerifyPaymentResult } from "./provider";

/**
 * Zarinpal sandbox provider.
 *
 * Talks to the real sandbox API:
 *   POST https://sandbox.zarinpal.com/pg/v4/payment/request.json
 *   POST https://sandbox.zarinpal.com/pg/v4/payment/verify.json
 * and sends the payer to https://sandbox.zarinpal.com/pg/StartPay/{authority}.
 *
 * Unit conversion: the Zarinpal v4 API denominates amounts in Rial;
 * Qestino's ledger is Toman, so amounts are multiplied by 10 at this
 * boundary — and nowhere else.
 *
 * Merchant: ZARINPAL_MERCHANT_ID env; the sandbox accepts the
 * well-known test merchant id used as the default below.
 */

const REQUEST_URL = "https://sandbox.zarinpal.com/pg/v4/payment/request.json";
const VERIFY_URL = "https://sandbox.zarinpal.com/pg/v4/payment/verify.json";
const START_PAY_URL = "https://sandbox.zarinpal.com/pg/StartPay";
const SANDBOX_TEST_MERCHANT = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx";

interface ZarinpalResponse {
  data?: { code?: number; authority?: string; ref_id?: number; message?: string };
  errors?: { code?: number; message?: string } | unknown[];
}

export class ZarinpalSandboxProvider implements PaymentProvider {
  readonly name = "zarinpal-sandbox";
  private readonly merchantId: string;

  constructor(merchantId: string = process.env.ZARINPAL_MERCHANT_ID ?? SANDBOX_TEST_MERCHANT) {
    this.merchantId = merchantId;
  }

  private async post(url: string, body: unknown): Promise<ZarinpalResponse> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      throw new PaymentError("gateway_unreachable", `Zarinpal sandbox unreachable: ${String(cause)}`);
    }
    if (!res.ok) {
      throw new PaymentError("gateway_http_error", `Zarinpal sandbox responded HTTP ${res.status}`);
    }
    return (await res.json().catch(() => ({}))) as ZarinpalResponse;
  }

  async requestPayment(input: RequestPaymentInput): Promise<RequestPaymentResult> {
    const body = await this.post(REQUEST_URL, {
      merchant_id: this.merchantId,
      amount: input.amount * 10, // Toman → Rial for the v4 API
      description: input.description,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    });
    const authority = body.data?.authority;
    if (body.data?.code !== 100 || !authority) {
      throw new PaymentError(
        "gateway_request_rejected",
        `Zarinpal sandbox rejected the payment request (code ${body.data?.code ?? "unknown"}): ${body.data?.message ?? ""}`,
      );
    }
    return { authority, payUrl: `${START_PAY_URL}/${authority}` };
  }

  async verifyPayment(input: { authority: string; amount: number }): Promise<VerifyPaymentResult> {
    const body = await this.post(VERIFY_URL, {
      merchant_id: this.merchantId,
      amount: input.amount * 10, // Toman → Rial
      authority: input.authority,
    });
    // 100 = verified now, 101 = already verified earlier (still a success —
    // the service layer adds its own idempotency on top of this).
    if ((body.data?.code === 100 || body.data?.code === 101) && body.data?.ref_id) {
      return { refId: String(body.data.ref_id), status: "verified" };
    }
    throw new PaymentError(
      "gateway_verify_failed",
      `Zarinpal sandbox verify failed (code ${body.data?.code ?? "unknown"}): ${body.data?.message ?? ""}`,
    );
  }
}
