import { NextResponse } from "next/server";
import { walletAccount } from "@/lib/ledger";
import { requireApiRole } from "@/server/credit";
import { getWalletBalance } from "@/server/payments/service";
import { store } from "@/server/store";

/** The signed-in customer's wallet: derived balance + own ledger entries. */
export async function GET() {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const entries = store
    .listLedgerEntries(walletAccount(auth.session.userId))
    .map((e) => ({ ...e }));
  return NextResponse.json({ balance: getWalletBalance(auth.session.userId), entries });
}
