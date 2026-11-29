import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { store } from "@/server/store";

/** Admin payout queue: every merchant payout request, newest first. */
export async function GET() {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ payouts: await store.listPayoutRequests() });
}
