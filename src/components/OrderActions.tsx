"use client";

import { CreditCard, Loader2, WalletCards } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

/**
 * Recovery actions for an order whose down payment has not completed:
 * retry the gateway (a NEW payment intent is created server-side) or
 * pay from the wallet instead.
 */
export function OrderActions({ orderId }: { orderId: string }) {
  const t = useTranslations("Orders");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const [busy, setBusy] = useState<"gateway" | "wallet" | null>(null);
  const [failed, setFailed] = useState(false);

  async function retryGateway() {
    setBusy("gateway");
    setFailed(false);
    try {
      const res = await fetch(`/api/orders/${orderId}/pay-gateway`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      const data = (await res.json().catch(() => null)) as { payUrl?: string } | null;
      if (!res.ok || !data?.payUrl) throw new Error("retry failed");
      window.location.href = data.payUrl;
    } catch {
      setFailed(true);
      setBusy(null);
    }
  }

  async function payWallet() {
    setBusy("wallet");
    setFailed(false);
    try {
      const res = await fetch(`/api/orders/${orderId}/pay-wallet`, { method: "POST" });
      if (!res.ok) throw new Error("wallet payment failed");
      router.refresh();
    } catch {
      setFailed(true);
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={retryGateway}
        disabled={busy !== null}
        className="flex items-center gap-2 rounded-xl bg-teal px-4 py-2.5 text-sm font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {busy === "gateway" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
        {t("retryGateway")}
      </button>
      <button
        type="button"
        onClick={payWallet}
        disabled={busy !== null}
        className="flex items-center gap-2 rounded-xl bg-surface-muted px-4 py-2.5 text-sm font-semibold transition hover:opacity-80 disabled:opacity-50"
      >
        {busy === "wallet" ? <Loader2 className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4" />}
        {t("payFromWallet")}
      </button>
      {failed && <span className="text-sm text-accent">{t("paymentFailed")}</span>}
    </div>
  );
}
