/**
 * Ledger core — pure functions, no I/O, unit-tested.
 *
 * The ledger is the single source of truth for money in Qestino:
 *
 *   balance(account) = Σ settled credits − Σ settled debits
 *
 * There is NO stored balance field anywhere in the system. Wallet
 * balances, merchant payables and platform fee totals are all derived
 * views over ledger entries, so the books can always be reconciled by
 * replaying the entries — a stored balance could silently drift from
 * the entries; a derived one cannot.
 *
 * Posting is idempotent: every entry carries a unique idempotencyKey.
 * Posting the same key twice returns the original entry and never
 * creates a second one, which is what makes payment-callback replays
 * safe (see server/payments).
 *
 * All amounts are positive integer Toman (see money.ts). Direction —
 * not sign — expresses which way money moved.
 */

export type LedgerDirection = "credit" | "debit";
export type LedgerStatus = "pending" | "settled" | "failed" | "refunded";
export type LedgerRefType =
  | "wallet_topup"
  | "order"
  | "installment"
  | "penalty"
  | "refund"
  | "payout"
  | "subscription"
  | "subscription_credit";

export interface LedgerEntry {
  id: string;
  /** e.g. wallet:<userId>, credit:<userId>, merchant:<merchantId>, platform:fees */
  accountId: string;
  direction: LedgerDirection;
  /** Positive integer Toman. */
  amount: number;
  status: LedgerStatus;
  refType: LedgerRefType;
  /** Id of the domain object this entry belongs to (order id, intent id, …). */
  refId: string;
  /** Unique across the whole ledger — the idempotency guarantee. */
  idempotencyKey: string;
  memo?: string;
  /**
   * Phase 5: set when a pending entry is settled as part of a
   * settlement batch. Together with `status`, this is the ONLY field
   * that may change after posting — amounts, accounts and directions
   * are immutable (see settlements.ts for the rationale).
   */
  settlementId?: string;
  createdAt: string; // ISO timestamp
}

export interface LedgerEntryInput {
  id: string;
  accountId: string;
  direction: LedgerDirection;
  amount: number;
  status: LedgerStatus;
  refType: LedgerRefType;
  refId: string;
  idempotencyKey: string;
  memo?: string;
  settlementId?: string;
  createdAt: string;
}

/** Ledger amounts must be positive safe integers (Toman). Zero is meaningless in a ledger. */
export function assertLedgerAmount(amount: number): number {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError(`ledger amount must be a positive integer number of Toman, got: ${amount}`);
  }
  return amount;
}

export function findByIdempotencyKey(entries: readonly LedgerEntry[], key: string): LedgerEntry | undefined {
  return entries.find((e) => e.idempotencyKey === key);
}

/**
 * Post an entry idempotently.
 * If an entry with the same idempotencyKey already exists, the existing
 * entry is returned unchanged and `created` is false — callers can
 * safely retry/replay without ever double-posting.
 */
export function postLedgerEntry(
  existing: readonly LedgerEntry[],
  input: LedgerEntryInput,
): { entry: LedgerEntry; created: boolean } {
  assertLedgerAmount(input.amount);
  if (!input.accountId) throw new RangeError("ledger entry requires an accountId");
  if (!input.idempotencyKey) throw new RangeError("ledger entry requires an idempotencyKey");
  const duplicate = findByIdempotencyKey(existing, input.idempotencyKey);
  if (duplicate) return { entry: duplicate, created: false };
  return { entry: { ...input }, created: true };
}

/**
 * The balance of one account, derived from settled entries only.
 * Pending entries are obligations, not money; failed/refunded entries
 * never move a balance.
 */
export function deriveBalance(entries: readonly LedgerEntry[], accountId: string): number {
  let balance = 0;
  for (const entry of entries) {
    if (entry.accountId !== accountId || entry.status !== "settled") continue;
    balance += entry.direction === "credit" ? entry.amount : -entry.amount;
  }
  return balance;
}

/** Sum of entries for an account filtered by status/direction — e.g. pending merchant settlements. */
export function sumEntries(
  entries: readonly LedgerEntry[],
  accountId: string,
  filter: { status?: LedgerStatus; direction?: LedgerDirection } = {},
): number {
  let total = 0;
  for (const entry of entries) {
    if (entry.accountId !== accountId) continue;
    if (filter.status && entry.status !== filter.status) continue;
    if (filter.direction && entry.direction !== filter.direction) continue;
    total += entry.amount;
  }
  return total;
}

/* Canonical account ids — one place, so typos cannot fork the books. */
export const walletAccount = (userId: string) => `wallet:${userId}`;
export const creditAccount = (userId: string) => `credit:${userId}`;
export const merchantAccount = (merchantId: string) => `merchant:${merchantId}`;
export const PLATFORM_FEES_ACCOUNT = "platform:fees";
