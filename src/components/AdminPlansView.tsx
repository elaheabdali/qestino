"use client";

import { Check, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import type { MerchantSubscription, SubscriptionPlan } from "@/lib/subscriptions";

export interface AdminSubscriptionRow {
  merchant: { id: string; nameFa: string; nameEn: string };
  subscription: MerchantSubscription | null;
}

interface PlanDraft {
  nameFa: string;
  nameEn: string;
  price: string;
  commissionPercent: string;
  active: boolean;
}

/**
 * Admin plans: inline-editable plan table + the merchant subscription
 * overview. Edits apply to future purchases/renewals only — the note
 * in the API and README: existing subscriptions keep their basis and
 * existing orders keep their snapshotted commission.
 */
export function AdminPlansView({ plans, subscriptions }: { plans: SubscriptionPlan[]; subscriptions: AdminSubscriptionRow[] }) {
  const t = useTranslations("Subscription");
  const locale = useLocale() as "fa" | "en";
  const [drafts, setDrafts] = useState<Record<string, PlanDraft>>(() =>
    Object.fromEntries(
      plans.map((p) => [
        p.id,
        { nameFa: p.nameFa, nameEn: p.nameEn, price: String(p.price), commissionPercent: String(p.commissionPercent), active: p.active },
      ]),
    ),
  );
  const [busy, setBusy] = useState<string>("");
  const [savedId, setSavedId] = useState<string>("");
  const [error, setError] = useState<string>("");

  function setDraft(id: string, patch: Partial<PlanDraft>) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
    setSavedId("");
  }

  async function save(plan: SubscriptionPlan) {
    const draft = drafts[plan.id];
    setBusy(plan.id);
    setError("");
    try {
      const res = await fetch(`/api/admin/plans/${plan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nameFa: draft.nameFa,
          nameEn: draft.nameEn,
          price: Number(draft.price.replace(/[^\d]/g, "")),
          commissionPercent: Number(draft.commissionPercent),
          active: draft.active,
        }),
      });
      if (!res.ok) {
        setError(t("admin.saveFailed"));
        return;
      }
      setSavedId(plan.id);
    } finally {
      setBusy("");
    }
  }

  const inputClass = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground";
  const labelClass = "block text-xs font-medium text-muted";

  return (
    <div>
      <div className="space-y-4">
        {plans.map((plan) => {
          const draft = drafts[plan.id];
          return (
            <div key={plan.id} className="rounded-3xl border border-border bg-surface p-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label className={labelClass} htmlFor={`pf-${plan.id}`}>{t("admin.nameFa")}</label>
                  <input id={`pf-${plan.id}`} value={draft.nameFa} onChange={(e) => setDraft(plan.id, { nameFa: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`pe-${plan.id}`}>{t("admin.nameEn")}</label>
                  <input id={`pe-${plan.id}`} dir="ltr" value={draft.nameEn} onChange={(e) => setDraft(plan.id, { nameEn: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`pp-${plan.id}`}>{t("admin.price")}</label>
                  <input id={`pp-${plan.id}`} dir="ltr" inputMode="numeric" value={draft.price} onChange={(e) => setDraft(plan.id, { price: e.target.value })} className={inputClass} />
                  <p className="mt-1 text-[11px] text-muted">{formatMoney(Number(draft.price.replace(/[^\d]/g, "")) || 0, locale)}</p>
                </div>
                <div>
                  <label className={labelClass} htmlFor={`pc-${plan.id}`}>{t("admin.commission")}</label>
                  <input id={`pc-${plan.id}`} dir="ltr" inputMode="decimal" value={draft.commissionPercent} onChange={(e) => setDraft(plan.id, { commissionPercent: e.target.value })} className={inputClass} />
                </div>
                <div className="flex items-end gap-3 pb-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={draft.active}
                      onChange={(e) => setDraft(plan.id, { active: e.target.checked })}
                      className="h-4 w-4 accent-[#0e7c7b]"
                    />
                    {t("admin.active")}
                  </label>
                  <button
                    type="button"
                    disabled={busy === plan.id}
                    onClick={() => void save(plan)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-4 py-2 text-sm font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === plan.id ? <Loader2 className="h-4 w-4 animate-spin" /> : savedId === plan.id ? <Check className="h-4 w-4" /> : null}
                    {savedId === plan.id ? t("admin.saved") : t("admin.save")}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {error && <p className="mt-3 text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>}

      <h2 className="mt-10 text-lg font-bold">{t("admin.subscriptionsTitle")}</h2>
      <div className="mt-3 overflow-x-auto rounded-3xl border border-border bg-surface">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border text-start text-muted">
              <th className="px-4 py-3 text-start font-semibold">{t("admin.merchant")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("admin.plan")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("admin.status")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("admin.periodEnd")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("admin.autoRenew")}</th>
            </tr>
          </thead>
          <tbody>
            {subscriptions.map(({ merchant, subscription }) => {
              const plan = subscription ? plans.find((p) => p.id === subscription.planId) : undefined;
              return (
                <tr key={merchant.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-semibold">{locale === "fa" ? merchant.nameFa : merchant.nameEn}</td>
                  <td className="px-4 py-3">{plan ? (locale === "fa" ? plan.nameFa : plan.nameEn) : t("admin.noSubscription")}</td>
                  <td className="px-4 py-3">
                    {subscription ? (
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${subscription.status === "active" ? "bg-teal text-teal-foreground" : "bg-accent text-accent-foreground"}`}>
                        {t(`status.${subscription.status}`)}
                      </span>
                    ) : (
                      t("admin.noSubscription")
                    )}
                  </td>
                  <td className="px-4 py-3">{subscription ? formatDueDate(new Date(subscription.periodEnd), locale) : "—"}</td>
                  <td className="px-4 py-3">{subscription ? (subscription.autoRenew ? t("admin.yes") : t("admin.no")) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
