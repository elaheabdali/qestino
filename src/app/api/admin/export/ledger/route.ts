import { requireApiRole } from "@/server/credit";
import { buildCsv, csvResponse } from "@/server/csv";
import { store } from "@/server/store";

/** Admin CSV export of the full ledger (raw integer Toman, ISO dates). */
export async function GET() {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const csv = buildCsv(
    ["id", "created_at", "account_id", "direction", "amount", "status", "ref_type", "ref_id", "idempotency_key", "settlement_id"],
    store
      .listLedgerEntries()
      .map((e) => [e.id, e.createdAt, e.accountId, e.direction, e.amount, e.status, e.refType, e.refId, e.idempotencyKey, e.settlementId ?? ""]),
  );
  return csvResponse("qestino-ledger.csv", csv);
}
