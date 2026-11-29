"use client";

import { motion } from "motion/react";
import { AlertTriangle, CreditCard, Loader2, WalletCards } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { buildSchedule, formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";

interface Props {
  productId: string;
  price: number;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  walletBalance: number;
}

const MONTH_OPTIONS = [3, 6, 12];

/**
 * BNPL checkout: term selection with a live schedule preview from the
 * real engine, an available-credit check that blocks over-limit
 * purchases before anything is submitted, and a choice of down-payment
 * method (gateway or wallet).
 */
export function CheckoutClient({ productId, price, creditLimit, usedCredit, availableCredit, walletBalance }: Props) {
  const t = useTranslations("Checkout");
  const to = useTranslations("Orders");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const [months, setMonths] = useState(6);
  const [downPercent, setDownPercent] = useState(25);
  const [payMethod, setPayMethod] = useState<"gateway" | "wallet">("gateway");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const schedule = useMemo(
    () => buildSchedule({ principal: price, downPaymentPercent: downPercent, months }),
    [price, downPercent, months],
  );
  const overCredit = schedule.financedTotal > availableCredit;
  const walletShort = walletBalance < schedule.downPayment;
  const blocked = overCredit || (payMethod === "wallet" && walletShort);

  async function confirm() {
    if (blocked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, months, downPaymentPercent: downPercent, payMethod, locale }),
      });
      const data = (await res.json().catch(() => null)) as
        | { kind?: string; payUrl?: string; order?: { id: string }; error?: string }
        | null;
      if (!res.ok || !data?.order) {
        setError(
          data?.error === "insufficient_credit"
            ? t("insufficientCredit")
            : data?.error === "merchant_inactive"
              ? t("merchantInactive")
              : t("failed"),
        );
        setBusy(false);
        return;
      }
      if (data.kind === "redirect" && data.payUrl) {
        window.location.href = data.payUrl;
        return;
      }
      // active (wallet) or gateway_failed — the order page shows the
      // outcome and, for gateway_failed, the retry actions.
      router.push(`/dashboard/orders/${data.order.id}`);
    } catch {
      setError(t("failed"));
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <section className="rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-bold">{t("months")}</h2>
          <div className="mt-3 flex gap-2">
            {MONTH_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMonths(m)}
                className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                  months === m ? "bg-teal text-teal-foreground" : "bg-surface-muted text-foreground hover:opacity-80"
                }`}
              >
                {t("monthsValue", { count: m })}
              </button>
            ))}
          </div>
          <h2 className="mt-6 font-bold">
            {t("downPayment")} — {downPercent}%
          </h2>
          <input
            type="range"
            min={10}
            max={50}
            step={5}
            value={downPercent}
            onChange={(e) => setDownPercent(Number(e.target.value))}
            className="mt-3 w-full accent-teal"
            aria-label={t("downPayment")}
          />
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">{t("totalPrice")}</dt>
              <dd className="font-semibold">{formatMoney(price, locale)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">{t("downPaymentAmount")}</dt>
              <dd className="font-semibold">{formatMoney(schedule.downPayment, locale)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">{t("fee")}</dt>
              <dd className="font-semibold">{formatMoney(schedule.serviceFee, locale)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">{t("financed")}</dt>
              <dd className="font-semibold">{formatMoney(schedule.financedTotal, locale)}</dd>
            </div>
            <div className="flex justify-between border-t border-border pt-2">
              <dt className="text-muted">{t("perInstallment")}</dt>
              <dd className="font-bold text-teal">{formatMoney(schedule.installments[0].amount, locale)}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-bold">{t("payMethod")}</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setPayMethod("gateway")}
              className={`flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold transition ${
                payMethod === "gateway" ? "bg-teal text-teal-foreground" : "bg-surface-muted hover:opacity-80"
              }`}
            >
              <CreditCard className="h-4 w-4" />
              {t("payGateway")}
            </button>
            <button
              type="button"
              onClick={() => setPayMethod("wallet")}
              className={`flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold transition ${
                payMethod === "wallet" ? "bg-teal text-teal-foreground" : "bg-surface-muted hover:opacity-80"
              }`}
            >
              <WalletCards className="h-4 w-4" />
              {t("payWallet")} · {formatMoney(walletBalance, locale)}
            </button>
          </div>
          <dl className="mt-4 space-y-1.5 text-sm text-muted">
            <div className="flex justify-between">
              <dt>{t("creditLimit")}</dt>
              <dd>{formatMoney(creditLimit, locale)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t("usedCredit")}</dt>
              <dd>{formatMoney(usedCredit, locale)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t("availableCredit")}</dt>
              <dd className="font-semibold text-foreground">{formatMoney(availableCredit, locale)}</dd>
            </div>
          </dl>
          {overCredit && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-surface-muted p-3 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              {t("insufficientCredit")}
            </p>
          )}
          {payMethod === "wallet" && walletShort && !overCredit && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-surface-muted p-3 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              {t("insufficientWallet")}
            </p>
          )}
          {error && <p className="mt-3 text-sm text-accent">{error}</p>}
          <button
            type="button"
            onClick={confirm}
            disabled={blocked || busy}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 font-bold text-accent-foreground transition hover:opacity-90 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? t("processing") : t("confirm")}
          </button>
        </section>
      </div>

      <section className="h-fit rounded-3xl border border-border bg-surface p-5">
        <h2 className="font-bold">{t("schedule")}</h2>
        <ul className="mt-3 divide-y divide-border">
          {schedule.installments.map((inst, i) => (
            <motion.li
              key={`${months}-${downPercent}-${inst.index}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              className="flex items-center justify-between py-2.5 text-sm"
            >
              <span className="text-muted">
                {to("installment", { index: inst.index })} · {formatDueDate(inst.dueDate, locale)}
              </span>
              <span className="font-semibold">{formatMoney(inst.amount, locale)}</span>
            </motion.li>
          ))}
        </ul>
      </section>
    </div>
  );
}
