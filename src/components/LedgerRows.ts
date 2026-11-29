import type { LedgerDirection, LedgerRefType, LedgerStatus } from "@/lib/ledger";

/** Serializable ledger row for the admin ledger explorer. */
export interface LedgerRowData {
  id: string;
  createdAt: string; // ISO
  accountId: string;
  /** wallet | credit | merchant | platform — derived from the account id prefix. */
  accountType: string;
  direction: LedgerDirection;
  amount: number;
  status: LedgerStatus;
  refType: LedgerRefType;
  refId: string;
  idempotencyKey: string;
  settlementId?: string;
}
