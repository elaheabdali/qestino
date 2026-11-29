import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { installmentErrorResponse } from "@/server/installment-http";
import { initiateOrderPayoffGateway, payoffOrderFromWallet } from "@/server/payments/service";
import { PaymentError } from "@/server/payments/provider";
import { enforceRateLimit } from "@/server/rate-limit";

const bodySchema = z.object({
  method: z.enum(["wallet", "gateway"]),
  locale: z.enum(["fa", "en"]).default("fa"),
});

/**
 * Early payoff of a whole order: every unpaid installment plus the
 * penalties accrued on overdue ones (future installments carry no
 * extra charge and no fee rebate). Wallet settles immediately with a
 * single aggregate debit; gateway creates one intent
 * (purpose=order_payoff) settled by the shared callback.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  // Payoff moves the whole remaining balance: rate-limited (Phase 9).
  const limited = enforceRateLimit(`payoff:${auth.session.userId}`, 10, 10 * 60_000);
  if (limited) return limited;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  try {
    if (parsed.data.method === "wallet") {
      const result = await payoffOrderFromWallet({ orderId: id, userId: auth.session.userId });
      return NextResponse.json({
        kind: "paid",
        total: result.total,
        penaltyTotal: result.penaltyTotal,
        order: { ...result.order, schedule: result.order.schedule.map((i) => ({ ...i })) },
      });
    }
    const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
    const result = await initiateOrderPayoffGateway({
      orderId: id,
      userId: auth.session.userId,
      locale: parsed.data.locale,
      callbackUrl,
    });
    return NextResponse.json({ kind: "redirect", payUrl: result.payUrl, total: result.total });
  } catch (error) {
    const mapped = installmentErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.code }, { status: 502 });
    }
    throw error;
  }
}
