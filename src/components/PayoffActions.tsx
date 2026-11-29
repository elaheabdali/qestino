"use client";

import { CreditCard, Loader2, WalletCards } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

/**
 * Early-payoff actions for a whole order: one aggregate wallet debit
 * or one gateway intent for the payoff total. The server recomputes
 * the total at settlement time — the amount shown here is a quote.
 */
export function PayoffActions({ orderId, amountLabel }: { orderId: string; amountLabel: string }) {
  const t = useTranslations("Installments");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const [busy, setBusy] = useState<"wallet" | "gateway" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function payoff(method: "wallet" | "gateway") {
    setBusy(method);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/payoff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, locale }),
      });
      const data = (await res.json().catch(() => null)) as { payUrl?: string } | null;
      if (res.status === 402) {
        setError(t("insufficientWallet"));
        setBusy(null);
        return;
      }
      if (!res.ok) throw new Error("payoff failed");
      if (method === "gateway" && data?.payUrl) {
        window.location.href = data.payUrl;
        return;
      }
      router.refresh();
    } catch {
      setError(t("payFailed"));
      setBusy(null);
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => payoff("wallet")}
        disabled={busy !== null}
        className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-accent-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {busy === "wallet" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <WalletCards className="h-3.5 w-3.5" />}
        {t("payoffCta", { amount: amountLabel })}
      </button>
      <button
        type="button"
        onClick={() => payoff("gateway")}
        disabled={busy !== null}
        className="flex items-center gap-1.5 rounded-lg bg-surface-muted px-3 py-1.5 text-xs font-bold transition hover:opacity-80 disabled:opacity-50"
      >
        {busy === "gateway" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />}
        {t("payGateway")}
      </button>
      {error && <span className="text-xs font-semibold text-accent">{error}</span>}
    </span>
  );
}
