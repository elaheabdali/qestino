import { NextResponse } from "next/server";
import type { CreditStatus } from "@/lib/credit";
import { requireApiRole, serializeApplicationSummary } from "@/server/credit";
import { store } from "@/server/store";

const STATUSES: CreditStatus[] = ["draft", "submitted", "under_review", "approved", "rejected"];

/** Admin review queue: submitted / under-review applications, filterable by status. */
export async function GET(req: Request) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const statusParam = new URL(req.url).searchParams.get("status") ?? undefined;
  const status = STATUSES.includes(statusParam as CreditStatus)
    ? (statusParam as CreditStatus)
    : undefined;
  const applications = await store.listCreditApplications(status);
  return NextResponse.json({ applications: applications.map(serializeApplicationSummary) });
}
