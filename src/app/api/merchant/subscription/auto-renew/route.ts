import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { ownMerchant } from "@/server/settlements";
import { subscriptionErrorResponse } from "@/server/subscription-http";
import { setAutoRenew } from "@/server/subscriptions";

const bodySchema = z.object({ autoRenew: z.boolean() });

/** Toggle auto-renewal on the merchant's subscription. */
export async function POST(req: Request) {
  const auth = await requireApiRole("merchant");
  if ("response" in auth) return auth.response;
  const merchant = await ownMerchant(auth.session.userId);
  if (!merchant) return NextResponse.json({ error: "merchant_not_found" }, { status: 404 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  try {
    const subscription = await setAutoRenew(merchant.id, parsed.data.autoRenew);
    return NextResponse.json({ subscription });
  } catch (error) {
    const response = subscriptionErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
