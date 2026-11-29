"use client";

import { CalendarClock, Check, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { formatDueDate } from "@/lib/installments";
import type { LedgerEntry } from "@/lib/ledger";
import { formatMoney } from "@/lib/money";
import { daysRemaining, type MerchantSubscription, type SubscriptionPlan } from "@/lib/subscriptions";
import type { PlanChangeQuote } from "@/server/subscriptions";

export interface SubscriptionOverviewData {
  merchant: { id: string; nameFa: string; nameEn: string };
  subscription?: MerchantSubscription | null;
  plans: SubscriptionPlan[];
  previews: PlanChangeQuote[];
  history: LedgerEntry[];
  availableBalance: number;
}

type ActionKind = "purchase" | "change";

/**
 * Merchant subscription panel: current plan card (status, days left,
 * auto-renew toggle), plan comparison cards whose purchase/change
 * buttons show the SERVER-priced pro-rated quote before confirming,
 * and the subscription ledger history. Every action re-reads the
 * overview from the API afterwards, so what is shown is always the
 * server's derived state — including a lazy auto-renew/expire that
 * the read itself may have triggered.
 */
export function MerchantSubscriptionView({ initial, payment }: { initial: SubscriptionOverviewData; payment?: string }) {
  const t = useTranslations("Subscription");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState<string>("");

  const sub = data.subscription ?? undefined;
  const currentPlan = sub ? data.plans.find((p) => p.id === sub.planId) : undefined;

  async function refresh() {
    const res = await fetch("/api/merchant/subscription").catch(() => null);
    if (res?.ok) setData((await res.json()) as SubscriptionOverviewData);
  }

  async function act(kind: ActionKind, planId: string, method: "balance" | "gateway") {
    setError("");
    setBusy(`${kind}:${planId}:${method}`);
    try {
      const res = await fetch(`/api/merchant/subscription/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, method, locale }),
      });
      const payload = (await res.json().catch(() => null)) as { kind?: string; payUrl?: string; error?: string } | null;
      if (!res.ok) {
        setError(payload?.error === "insufficient_balance" ? t("insufficientBalance") : t("actionFailed"));
        return;
      }
      if (payload?.kind === "redirect" && payload.payUrl) {
        window.location.assign(payload.payUrl);
        return;
      }
      await refresh();
    } finally {
      setBusy("");
    }
  }

  async function toggleAutoRenew() {
    if (!sub) return;
    setBusy("auto-renew");
    try {
      const res = await fetch("/api/merchant/subscription/auto-renew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoRenew: !sub.autoRenew }),
      });
      if (res.ok) await refresh();
      else setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      {payment === "success" && (
        <p className="mb-4 rounded-2xl border border-teal bg-surface px-4 py-3 text-sm font-semibold text-teal">{t("paymentSuccess")}</p>
      )}
      {payment === "failed" && (
        <p className="mb-4 rounded-2xl border border-accent bg-surface px-4 py-3 text-sm font-semibold text-accent">{t("paymentFailed")}</p>
      )}
      {sub?.status === "expired" && (
        <p className="mb-4 rounded-2xl border border-accent bg-surface px-4 py-3 text-sm font-semibold text-accent">{t("expiredBanner")}</p>
      )}

      {/* Current plan */}
      <div className="rounded-3xl border border-border bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm text-muted">
              <Sparkles className="h-4 w-4 text-teal" />
              {t("currentPlan")}
            </p>
            {sub && currentPlan ? (
              <>
                <p className="mt-2 text-2xl font-bold">{locale === "fa" ? currentPlan.nameFa : currentPlan.nameEn}</p>
                <p className="mt-1 text-sm text-muted">
                  {formatMoney(currentPlan.price, locale)} · {t("perMonth")} · {t("commission")}: {currentPlan.commissionPercent.toLocaleString(locale === "fa" ? "fa-IR" : "en-US")}٪
                </p>
              </>
            ) : (
              <p className="mt-2 text-lg font-bold">{t("noSubscription")}</p>
            )}
          </div>
          {sub && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                sub.status === "active" ? "bg-teal text-teal-foreground" : "bg-accent text-accent-foreground"
              }`}
            >
              {t(`status.${sub.status}`)}
            </span>
          )}
        </div>
        {sub && (
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="h-4 w-4 text-teal" />
              {t("periodEnd")}: {formatDueDate(new Date(sub.periodEnd), locale)}
              {sub.status === "active" && <> · {t("daysLeft", { days: daysRemaining(sub, new Date()) })}</>}
            </span>
            <span>
              {t("availableBalance")}: <span className="font-bold text-foreground">{formatMoney(data.availableBalance, locale)}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={sub.autoRenew}
              disabled={busy === "auto-renew"}
              onClick={() => void toggleAutoRenew()}
              className="inline-flex items-center gap-2 font-semibold text-foreground"
            >
              <span className={`flex h-6 w-11 items-center rounded-full px-0.5 transition ${sub.autoRenew ? "bg-teal justify-end" : "bg-border justify-start"}`}>
                <span className="h-5 w-5 rounded-full bg-surface shadow" />
              </span>
              {t("autoRenew")}
            </button>
          </div>
        )}
      </div>

      {error && <p className="mt-4 text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>}

      {/* Plans */}
      <h2 className="mt-8 text-lg font-bold">{t("plansTitle")}</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        {data.previews.map((preview, i) => {
          const plan = preview.plan;
          const isCurrent = preview.action === "current";
          const kind: ActionKind = preview.action === "purchase" ? "purchase" : "change";
          return (
            <motion.div
              key={plan.id}
              initial={reduceMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: i * 0.06 }}
              className={`flex flex-col rounded-3xl border bg-surface p-5 ${isCurrent ? "border-teal" : "border-border"}`}
            >
              <p className="font-bold">{locale === "fa" ? plan.nameFa : plan.nameEn}</p>
              <p className="mt-2 text-2xl font-bold">{formatMoney(plan.price, locale)}</p>
              <p className="text-xs text-muted">
                {t("perMonth")} · {t("commission")}: {plan.commissionPercent.toLocaleString(locale === "fa" ? "fa-IR" : "en-US")}٪
              </p>
              {isCurrent ? (
                <p className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-teal">
                  <Check className="h-4 w-4" />
                  {t("current")}
                </p>
              ) : (
                <>
                  <div className="mt-4 space-y-1 text-xs text-muted">
                    {preview.action === "change" && preview.unusedCredit > 0 && <p>{t("creditPreview", { amount: formatMoney(preview.unusedCredit, locale) })}</p>}
                    {preview.charge > 0 ? (
                      <p className="font-semibold text-foreground">{t("chargePreview", { amount: formatMoney(preview.charge, locale) })}</p>
                    ) : (
                      <p className="font-semibold text-teal">{t("freeChange")}</p>
                    )}
                    {preview.excessCredit > 0 && <p>{t("excessPreview", { amount: formatMoney(preview.excessCredit, locale) })}</p>}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      disabled={busy !== ""}
                      onClick={() => void act(kind, plan.id, "balance")}
                      className="flex-1 rounded-xl bg-teal px-3 py-2.5 text-sm font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-50"
                    >
                      {busy === `${kind}:${plan.id}:balance` ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : `${preview.action === "purchase" ? t("purchase") : t("change")} · ${t("payBalance")}`}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== "" || preview.charge === 0}
                      onClick={() => void act(kind, plan.id, "gateway")}
                      className="flex-1 rounded-xl border border-border px-3 py-2.5 text-sm font-semibold transition hover:bg-surface-muted disabled:opacity-40"
                    >
                      {busy === `${kind}:${plan.id}:gateway` ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t("payGateway")}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          );
        })}
      </div>

      {/* History */}
      <h2 className="mt-8 flex items-center gap-2 text-lg font-bold">
        <RefreshCw className="h-5 w-5 text-teal" />
        {t("historyTitle")}
      </h2>
      {data.history.length === 0 ? (
        <p className="mt-3 rounded-3xl border border-border bg-surface p-6 text-center text-sm text-muted">{t("historyEmpty")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {data.history.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
              <span className="text-muted">{t(`refType.${e.refType}`)}</span>
              <span className="text-muted">{formatDueDate(new Date(e.createdAt), locale)}</span>
              <span className={`font-bold ${e.direction === "credit" ? "text-teal" : ""}`}>
                {t(`direction.${e.direction}`)} · {formatMoney(e.amount, locale)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
