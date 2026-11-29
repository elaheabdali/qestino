import { describe, expect, it } from "vitest";
import {
  deriveBalance,
  postLedgerEntry,
  sumEntries,
  walletAccount,
  type LedgerEntry,
  type LedgerEntryInput,
} from "./ledger";

let seq = 0;
function input(partial: Partial<LedgerEntryInput> = {}): LedgerEntryInput {
  seq += 1;
  return {
    id: `e${seq}`,
    accountId: walletAccount("u1"),
    direction: "credit",
    amount: 100_000,
    status: "settled",
    refType: "wallet_topup",
    refId: "intent-1",
    idempotencyKey: `key-${seq}`,
    createdAt: new Date(2025, 0, seq).toISOString(),
    ...partial,
  };
}

describe("deriveBalance", () => {
  it("sums settled credits minus settled debits", () => {
    const entries: LedgerEntry[] = [
      { ...input(), amount: 500_000 },
      { ...input(), amount: 200_000 },
      { ...input(), direction: "debit", amount: 150_000 },
    ];
    expect(deriveBalance(entries, walletAccount("u1"))).toBe(550_000);
  });

  it("ignores pending, failed and refunded entries", () => {
    const entries: LedgerEntry[] = [
      { ...input(), amount: 500_000, status: "settled" },
      { ...input(), amount: 900_000, status: "pending" },
      { ...input(), amount: 900_000, status: "failed" },
      { ...input(), amount: 900_000, status: "refunded" },
    ];
    expect(deriveBalance(entries, walletAccount("u1"))).toBe(500_000);
  });

  it("only counts the requested account", () => {
    const entries: LedgerEntry[] = [
      { ...input(), amount: 500_000 },
      { ...input(), accountId: walletAccount("u2"), amount: 700_000 },
    ];
    expect(deriveBalance(entries, walletAccount("u1"))).toBe(500_000);
    expect(deriveBalance(entries, walletAccount("u2"))).toBe(700_000);
    expect(deriveBalance(entries, "merchant:m1")).toBe(0);
  });
});

describe("postLedgerEntry idempotency", () => {
  it("posts a new entry for a new key", () => {
    const { entry, created } = postLedgerEntry([], input({ idempotencyKey: "k1" }));
    expect(created).toBe(true);
    expect(entry.idempotencyKey).toBe("k1");
  });

  it("returns the existing entry and never double-posts the same key", () => {
    const first = postLedgerEntry([], input({ idempotencyKey: "dup", amount: 300_000 }));
    const second = postLedgerEntry([first.entry], input({ idempotencyKey: "dup", amount: 300_000 }));
    expect(second.created).toBe(false);
    expect(second.entry.id).toBe(first.entry.id);
    // Balance over the (single) entry list is counted once.
    expect(deriveBalance([first.entry], walletAccount("u1"))).toBe(300_000);
  });

  it("rejects zero, negative and fractional amounts", () => {
    expect(() => postLedgerEntry([], input({ amount: 0 }))).toThrow(RangeError);
    expect(() => postLedgerEntry([], input({ amount: -5 }))).toThrow(RangeError);
    expect(() => postLedgerEntry([], input({ amount: 10.5 }))).toThrow(RangeError);
  });
});

describe("sumEntries", () => {
  it("sums pending merchant credits separately from settled ones", () => {
    const entries: LedgerEntry[] = [
      { ...input(), accountId: "merchant:m1", amount: 1_000_000, status: "pending" },
      { ...input(), accountId: "merchant:m1", amount: 2_000_000, status: "pending" },
      { ...input(), accountId: "merchant:m1", amount: 500_000, status: "settled" },
    ];
    expect(sumEntries(entries, "merchant:m1", { status: "pending", direction: "credit" })).toBe(3_000_000);
    expect(sumEntries(entries, "merchant:m1", { status: "settled" })).toBe(500_000);
  });
});
