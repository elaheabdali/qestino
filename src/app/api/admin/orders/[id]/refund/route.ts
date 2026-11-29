import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { settlementErrorResponse } from "@/server/settlement-http";
import { getRefundBreakdown, refundOrder } from "@/server/settlements";

/** Refund preview: the exact breakdown the confirm modal shows before executing. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  try {
    return NextResponse.json({ breakdown: await getRefundBreakdown(id) });
  } catch (error) {
    const mapped = settlementErrorResponse(error);
    if (mapped) return mapped;
    throw error;
  }
}

/**
 * Execute a refund of an ACTIVE order — exactly once (a second attempt
 * is a 409). Model: wallet is credited the down payment + paid
 * installment amounts (paid penalties are NOT refunded); the merchant
 * share / platform fee are voided if pending or clawed back if settled.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  try {
    const result = await refundOrder({ adminId: auth.session.userId, orderId: id });
    return NextResponse.json({ breakdown: result.breakdown });
  } catch (error) {
    const mapped = settlementErrorResponse(error);
    if (mapped) return mapped;
    throw error;
  }
}
