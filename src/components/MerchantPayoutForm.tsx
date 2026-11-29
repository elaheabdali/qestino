"use client";

import { Loader2, Send } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney, parseDigits } from "@/lib/money";

/** Merchant payout request form — validated again on the server against the derived available balance. */
export function MerchantPayoutForm({ availableBalance }: { availableBalance: number }) {
  const t = useTranslations("MerchantPanel");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const amount = parseDigits(raw);
  const valid = Number.isSafeInteger(amount) && amount > 0 && amount <= availableBalance;

  async function submit() {
    if (!valid) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/merchant/payouts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount }),
      });
      if (!res.ok) throw new Error("failed");
      setRaw("");
      setMessage({ kind: "ok", text: t("payoutRequested") });
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t("payoutFailed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-3xl border border-border bg-surface p-5">
      <h3 className="font-bold">{t("requestPayout")}</h3>
      <p className="mt-1 text-sm text-muted">
        {t("availableBalance")}: {formatMoney(availableBalance, locale)}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <input
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          inputMode="numeric"
          placeholder={t("payoutAmountPlaceholder")}
          aria-label={t("payoutAmount")}
          className="min-w-52 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm"
        />
        <button
          type="button"
          disabled={!valid || busy}
          onClick={() => void submit()}
          className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-teal-foreground transition enabled:hover:opacity-90 disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {t("payoutSubmit")}
        </button>
      </div>
      {raw && !valid && <p className="mt-2 text-xs text-accent">{t("payoutInvalid")}</p>}
      {message && <p className={`mt-2 text-sm ${message.kind === "ok" ? "text-teal" : "text-accent"}`}>{message.text}</p>}
    </div>
  );
}
