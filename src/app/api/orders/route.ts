import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { createBnplOrder, OrderError } from "@/server/payments/service";
import { enforceRateLimit } from "@/server/rate-limit";
import { store } from "@/server/store";

const bodySchema = z.object({
  productId: z.string().min(1),
  months: z.number().int(),
  downPaymentPercent: z.number().min(10).max(50),
  payMethod: z.enum(["gateway", "wallet"]),
  locale: z.enum(["fa", "en"]).default("fa"),
});

/** The signed-in customer's orders, newest first. */
export async function GET() {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ orders: (await store.listOrdersByUser(auth.session.userId)).map((o) => ({ ...o })) });
}

/**
 * Create a BNPL order. Three outcomes:
 *  - wallet: order is active immediately (201)
 *  - gateway: order is payment_pending and the client redirects to payUrl (201)
 *  - gateway request failed: order is payment_failed with a retry path (201,
 *    deliberately not a 5xx — the order is the recovery handle)
 */
export async function POST(req: Request) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  // Checkout start is a payment initiation: rate-limited per user (Phase 9).
  const limited = enforceRateLimit(`checkout:${auth.session.userId}`, 10, 10 * 60_000);
  if (limited) return limited;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
  try {
    const result = await createBnplOrder({
      userId: auth.session.userId,
      productId: parsed.data.productId,
      months: parsed.data.months,
      downPaymentPercent: parsed.data.downPaymentPercent,
      payMethod: parsed.data.payMethod,
      locale: parsed.data.locale,
      callbackUrl,
    });
    if (result.kind === "active") {
      return NextResponse.json({ kind: "active", order: { ...result.order } }, { status: 201 });
    }
    if (result.kind === "redirect") {
      return NextResponse.json({ kind: "redirect", order: { ...result.order }, payUrl: result.payUrl }, { status: 201 });
    }
    return NextResponse.json(
      { kind: "gateway_failed", order: { ...result.order }, error: result.error.code },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof OrderError) {
      const status = error.code === "product_not_found" ? 404 : 422;
      return NextResponse.json({ error: error.code }, { status });
    }
    throw error;
  }
}
