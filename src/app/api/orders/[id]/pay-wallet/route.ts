import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { OrderError, payOrderFromWallet } from "@/server/payments/service";

/** Pay a pending/failed order's down payment from the wallet and activate it. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  try {
    const order = await payOrderFromWallet({ orderId: id, userId: auth.session.userId });
    return NextResponse.json({ order: { ...order } });
  } catch (error) {
    if (error instanceof OrderError) {
      return NextResponse.json({ error: error.code }, { status: error.code === "product_not_found" ? 404 : 422 });
    }
    throw error;
  }
}
