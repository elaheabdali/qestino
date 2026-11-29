import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { csvResponse, ordersToCsv } from "@/server/csv";
import { ownMerchant } from "@/server/settlements";
import { store } from "@/server/store";

/** Merchant CSV export — strictly scoped to the signed-in merchant's own orders. */
export async function GET() {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  const own = (await store.listOrders()).filter((o) => o.merchantId === merchant.id);
  return csvResponse("qestino-my-orders.csv", ordersToCsv(own));
}
