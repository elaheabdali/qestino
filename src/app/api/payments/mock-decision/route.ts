import { NextResponse } from "next/server";
import { z } from "zod";
import { getPaymentProvider, MockProvider } from "@/server/payments";
import { PaymentError } from "@/server/payments/provider";

const bodySchema = z.object({
  authority: z.string().min(1),
  outcome: z.enum(["success", "fail"]),
});

/**
 * Records the payer's explicit choice on the simulated gateway page.
 * Only exists while the mock provider is active — with a real gateway
 * this decision is made on the gateway's own page, not ours.
 */
export async function POST(req: Request) {
  const provider = getPaymentProvider();
  if (!(provider instanceof MockProvider)) {
    return NextResponse.json({ error: "mock_not_active" }, { status: 404 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  try {
    provider.setOutcome(parsed.data.authority, parsed.data.outcome);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.code }, { status: 404 });
    }
    throw error;
  }
}
