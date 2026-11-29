import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { OrderError, retryOrderGatewayPayment } from "@/server/payments/service";
import { PaymentError } from "@/server/payments/provider";
import { enforceRateLimit } from "@/server/rate-limit";

const bodySchema = z.object({ locale: z.enum(["fa", "en"]).default("fa") });

/**
 * Retry a pending/failed order's down payment with a NEW payment
 * intent — the old failed intent is never reused, so a retry can
 * never collide with a late callback from the previous attempt.
 *
 * Body contract (Phase 9): the body is optional (locale defaults to
 * fa), but a body that IS sent must be valid JSON matching the
 * schema — malformed input is a 400, never a silent default.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  // A retry is a payment initiation: rate-limited per user (Phase 9).
  const limited = enforceRateLimit(`pay-gateway:${auth.session.userId}`, 10, 10 * 60_000);
  if (limited) return limited;
  const raw = await req.text();
  let locale: "fa" | "en" = "fa";
  if (raw.trim().length > 0) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    locale = parsed.data.locale;
  }
  const { id } = await params;
  const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
  try {
    const { payUrl } = await retryOrderGatewayPayment({
      orderId: id,
      userId: auth.session.userId,
      locale,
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
