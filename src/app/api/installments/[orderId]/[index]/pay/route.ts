import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { installmentErrorResponse } from "@/server/installment-http";
import {
  initiateInstallmentGatewayPayment,
  payInstallmentFromWallet,
} from "@/server/payments/service";
import { enforceRateLimit } from "@/server/rate-limit";
import { PaymentError } from "@/server/payments/provider";

const bodySchema = z.object({
  method: z.enum(["wallet", "gateway"]),
  locale: z.enum(["fa", "en"]).default("fa"),
});

/**
 * Pay ONE installment of an active order.
 *  - wallet: settles immediately (amount + penalty derived as of now);
 *    insufficient balance → 402 with NO ledger writes; paying an
 *    already-paid installment → 409.
 *  - gateway: creates a PaymentIntent (purpose=installment_payment) and
 *    returns the pay URL; the shared callback settles it exactly once.
 *    If the installment is already paid, this is an idempotent no-op.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ orderId: string; index: string }> },
) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  // Installment payment moves money (wallet) or starts a gateway
  // payment: rate-limited per user (Phase 9).
  const limited = enforceRateLimit(`installment-pay:${auth.session.userId}`, 20, 10 * 60_000);
  if (limited) return limited;
  const { orderId, index } = await params;
  const installmentIndex = Number.parseInt(index, 10);
  if (!Number.isInteger(installmentIndex) || installmentIndex < 1) {
    return NextResponse.json({ error: "installment_not_found" }, { status: 404 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  try {
    if (parsed.data.method === "wallet") {
      const result = await payInstallmentFromWallet({
        orderId,
        userId: auth.session.userId,
        index: installmentIndex,
      });
      return NextResponse.json({
        kind: "paid",
        penalty: result.penalty,
        total: result.total,
        order: { ...result.order, schedule: result.order.schedule.map((i) => ({ ...i })) },
      });
    }
    const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
    const result = await initiateInstallmentGatewayPayment({
      orderId,
      userId: auth.session.userId,
      index: installmentIndex,
      locale: parsed.data.locale,
      callbackUrl,
    });
    if (result.kind === "already_paid") {
      return NextResponse.json({ kind: "already_paid" });
    }
    return NextResponse.json({ kind: "redirect", payUrl: result.payUrl });
  } catch (error) {
    const mapped = installmentErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.code }, { status: 502 });
    }
    throw error;
  }
}
