import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { runReconciliation } from "@/server/reconciliation";

/** Run the reconciliation checker on demand and return the full report. */
export async function GET() {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ report: await runReconciliation() });
}
