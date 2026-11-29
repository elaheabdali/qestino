"use client";

import { CreditCard, Loader2, WalletCards } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

/**
 * Pay actions for ONE unpaid installment: from the wallet (settles
 * immediately, server derives amount + penalty) or via the gateway
 * (redirect; the shared callback settles it exactly once).
 */
export function InstallmentPayActions({ orderId, index }: { orderId: string; index: number }) {
  const t = useTranslations("Installments");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const [busy, setBusy] = useState<"wallet" | "gateway" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pay(method: "wallet" | "gateway") {
    setBusy(method);
    setError(null);
    try {
      const res = await fetch(`/api/installments/${orderId}/${index}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, locale }),
      });
      const data = (await res.json().catch(() => null)) as { payUrl?: string; error?: string } | null;
      if (res.status === 402) {
        setError(t("insufficientWallet"));
        setBusy(null);
        return;
      }
      if (res.status === 409) {
        setError(t("alreadyPaid"));
        setBusy(null);
        router.refresh();
        return;
      }
      if (!res.ok) throw new Error("pay failed");
      if (method === "gateway") {
        if (data?.payUrl) {
          window.location.href = data.payUrl;
          return;
        }
        // kind=already_paid: nothing to redirect to — just refresh.
        router.refresh();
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
        onClick={() => pay("wallet")}
        disabled={busy !== null}
        className="flex items-center gap-1.5 rounded-lg bg-teal px-3 py-1.5 text-xs font-bold text-teal-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {busy === "wallet" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <WalletCards className="h-3.5 w-3.5" />}
        {t("payWallet")}
      </button>
      <button
        type="button"
        onClick={() => pay("gateway")}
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
