import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { initiateWalletTopUp } from "@/server/payments/service";
import { PaymentError } from "@/server/payments/provider";
import { enforceRateLimit } from "@/server/rate-limit";

const bodySchema = z.object({
  amount: z.number().int().positive().max(500_000_000),
  locale: z.enum(["fa", "en"]).default("fa"),
});

/**
 * Start a wallet top-up: creates a PaymentIntent and returns the
 * gateway URL to redirect the payer to. The money only lands when the
 * callback verifies — never here.
 */
export async function POST(req: Request) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  // Payment initiation is rate-limited per user (Phase 9): 10 top-up
  // starts per 10 minutes is far above any honest usage.
  const limited = enforceRateLimit(`topup:${auth.session.userId}`, 10, 10 * 60_000);
  if (limited) return limited;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const callbackUrl = `${new URL(req.url).origin}/api/payments/callback`;
  try {
    const { intent, payUrl } = await initiateWalletTopUp({
      userId: auth.session.userId,
      amount: parsed.data.amount,
      locale: parsed.data.locale,
      callbackUrl,
    });
    return NextResponse.json({ intentId: intent.id, payUrl });
  } catch (error) {
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: "gateway_unavailable", code: error.code }, { status: 502 });
    }
    throw error;
  }
}
