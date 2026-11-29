import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { settlementErrorResponse } from "@/server/settlement-http";
import { settleMerchant, settleOrdersShares } from "@/server/settlements";

const bodySchema = z.object({
  merchantId: z.string().optional(),
  entryIds: z.array(z.string()).optional(),
  orderIds: z.array(z.string()).optional(),
});

/**
 * Admin settlement action. Two shapes:
 *  - { merchantId, entryIds? } → one batch flipping that merchant's
 *    pending share entries (all of them, or the selected subset)
 *  - { orderIds } → bulk action from the orders table: the pending
 *    shares of the selected orders, one batch per merchant
 */
export async function POST(req: Request) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  try {
    if (parsed.data.orderIds && parsed.data.orderIds.length > 0) {
      const settlements = await settleOrdersShares({ adminId: auth.session.userId, orderIds: parsed.data.orderIds });
      return NextResponse.json({ settlements });
    }
    if (parsed.data.merchantId) {
      const settlement = await settleMerchant({
        adminId: auth.session.userId,
        merchantId: parsed.data.merchantId,
        entryIds: parsed.data.entryIds,
      });
      return NextResponse.json({ settlements: [settlement] });
    }
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  } catch (error) {
    const mapped = settlementErrorResponse(error);
    if (mapped) return mapped;
    throw error;
  }
}
