import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { OrderError, retryOrderGatewayPayment } from "@/server/payments/service";
import { PaymentError } from "@/server/payments/provider";

const bodySchema = z.object({ locale: z.enum(["fa", "en"]).default("fa") });

/**
 * Retry a pending/failed order's down payment with a NEW payment
 * intent — the old failed intent is never reused, so a retry can
 * never collide with a late callback from the previous attempt.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  const { id } = await params;
  const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
  try {
    const { payUrl } = await retryOrderGatewayPayment({
      orderId: id,
      userId: auth.session.userId,
      locale: parsed.success ? parsed.data.locale : "fa",
      callbackUrl,
    });
    return NextResponse.json({ payUrl });
  } catch (error) {
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: "gateway_unavailable", code: error.code }, { status: 502 });
    }
    if (error instanceof OrderError) {
      return NextResponse.json({ error: error.code }, { status: error.code === "product_not_found" ? 404 : 422 });
    }
    throw error;
  }
}
