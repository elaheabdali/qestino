"use client";

import { Check, Loader2, Wallet, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import type { PayoutRequest } from "@/server/store";

export interface MerchantSettlementRow {
  id: string;
  name: string;
  pendingTotal: number;
  availableBalance: number;
}

/**
 * Admin settlements: per-merchant pending totals with a settle action,
 * and the payout approval queue. Approving posts the payout debit on
 * the server; rejecting requires a note.
 */
export function AdminSettlementsView({
  merchants,
  payouts,
}: {
  merchants: MerchantSettlementRow[];
  payouts: PayoutRequest[];
}) {
  const t = useTranslations("AdminOps");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const merchantName = (id: string) => merchants.find((m) => m.id === id)?.name ?? id;
  const pendingPayouts = payouts.filter((p) => p.status === "pending");
  const decidedPayouts = payouts.filter((p) => p.status !== "pending");

  async function call(id: string, fn: () => Promise<Response>) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fn();
      if (!res.ok) throw new Error("failed");
      router.refresh();
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusyId(null);
    }
  }

  function settle(merchantId: string) {
    void call(`settle:${merchantId}`, () =>
      fetch("/api/admin/settlements/settle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ merchantId }),
      }),
    );
  }

  function decide(payout: PayoutRequest, approve: boolean) {
    void call(`payout:${payout.id}`, () =>
      fetch(`/api/admin/payouts/${payout.id}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approve, note: notes[payout.id] }),
      }),
    );
  }

  return (
    <div>
      {error && <p className="mb-4 rounded-2xl border border-border bg-surface p-3 text-sm text-accent">{error}</p>}

      <h2 className="text-lg font-bold">{t("merchantSettlements")}</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {merchants.map((m) => (
          <div key={m.id} className="rounded-3xl border border-border bg-surface p-5">
            <p className="font-bold">{m.name}</p>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">{t("pendingSettlement")}</dt>
                <dd className="font-semibold">{formatMoney(m.pendingTotal, locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t("availableBalance")}</dt>
                <dd className="font-semibold">{formatMoney(m.availableBalance, locale)}</dd>
              </div>
            </dl>
            <button
              type="button"
              disabled={m.pendingTotal <= 0 || busyId === `settle:${m.id}`}
              onClick={() => settle(m.id)}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2 text-sm font-bold text-teal-foreground transition enabled:hover:opacity-90 disabled:opacity-40"
            >
              {busyId === `settle:${m.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
              {t("settleAll")}
            </button>
          </div>
        ))}
      </div>

      <h2 className="mt-8 text-lg font-bold">{t("payoutQueue")}</h2>
      {pendingPayouts.length === 0 ? (
        <p className="mt-3 rounded-3xl border border-border bg-surface p-6 text-center text-sm text-muted">{t("payoutQueueEmpty")}</p>
      ) : (
        <div className="mt-3 space-y-3">
          {pendingPayouts.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-3xl border border-border bg-surface p-4">
              <div className="min-w-40 flex-1">
                <p className="font-bold">{merchantName(p.merchantId)}</p>
                <p className="text-sm text-muted">
                  {formatMoney(p.amount, locale)} · {formatDueDate(new Date(p.createdAt), locale)}
                </p>
              </div>
              <input
                value={notes[p.id] ?? ""}
                onChange={(e) => setNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                placeholder={t("decisionNote")}
                aria-label={t("decisionNote")}
                className="min-w-48 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={busyId === `payout:${p.id}`}
                onClick={() => decide(p, true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-4 py-2 text-sm font-bold text-teal-foreground transition enabled:hover:opacity-90 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {t("approve")}
              </button>
              <button
                type="button"
                disabled={busyId === `payout:${p.id}` || !(notes[p.id] ?? "").trim()}
                title={!(notes[p.id] ?? "").trim() ? t("noteRequired") : undefined}
                onClick={() => decide(p, false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2 text-sm font-bold transition enabled:hover:bg-surface-muted disabled:opacity-40"
              >
                <X className="h-4 w-4" />
                {t("reject")}
              </button>
            </div>
          ))}
        </div>
      )}

      {decidedPayouts.length > 0 && (
        <>
          <h3 className="mt-8 font-bold">{t("payoutHistory")}</h3>
          <div className="mt-3 space-y-2">
            {decidedPayouts.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
                <span className="font-semibold">{merchantName(p.merchantId)}</span>
                <span>{formatMoney(p.amount, locale)}</span>
                <span className={p.status === "approved" ? "font-bold text-teal" : "font-bold text-accent"}>
                  {t(`payoutStatus.${p.status}`)}
                </span>
                {p.note && <span className="text-muted">{p.note}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
