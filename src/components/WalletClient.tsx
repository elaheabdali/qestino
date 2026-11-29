"use client";

import { Loader2, WalletCards } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { formatMoney, parseDigits } from "@/lib/money";

const QUICK_AMOUNTS = [500_000, 1_000_000, 5_000_000, 10_000_000];

/** Top-up form: amount (typed with live money formatting) + quick chips. */
export function WalletClient({ locale }: { locale: "fa" | "en" }) {
  const t = useTranslations("Wallet");
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const amount = parseDigits(raw);
  const valid = Number.isSafeInteger(amount) && amount > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount, locale }),
      });
      const data = (await res.json().catch(() => null)) as { payUrl?: string } | null;
      if (!res.ok || !data?.payUrl) throw new Error("topup failed");
      window.location.href = data.payUrl;
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-3xl border border-border bg-surface p-5">
      <h2 className="flex items-center gap-2 font-bold">
        <WalletCards className="h-5 w-5 text-teal" />
        {t("topUp")}
      </h2>
      <label className="mt-4 block text-sm text-muted" htmlFor="topup-amount">
        {t("amount")}
      </label>
      <input
        id="topup-amount"
        inputMode="numeric"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        placeholder={formatMoney(1_000_000, locale)}
        className="mt-1.5 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK_AMOUNTS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setRaw(String(chip))}
            className="rounded-full border border-border bg-surface-muted px-3 py-1.5 text-xs font-semibold transition hover:opacity-80"
          >
            {formatMoney(chip, locale)}
          </button>
        ))}
      </div>
      {error && <p className="mt-3 text-sm text-accent">{t("gatewayError")}</p>}
      <button
        type="submit"
        disabled={!valid || busy}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-teal px-4 py-2.5 font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {t("topUpCta")}
      </button>
    </form>
  );
}
