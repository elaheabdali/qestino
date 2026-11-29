"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BadgeCheck, Ban, FileText, Loader2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { suggestedCreditLimit, type CreditApplication } from "@/lib/credit";
import { formatDueDate } from "@/lib/installments";
import { formatMoney, parseDigits } from "@/lib/money";
import { Link } from "@/i18n/navigation";

/**
 * The decision form is its own component so its state can be
 * initialised from the loaded application (suggested limit as the
 * default) without an effect.
 */
function DecisionPanel({ app }: { app: CreditApplication }) {
  const t = useTranslations("AdminCredit");
  const tc = useTranslations("Credit");
  const locale = useLocale() as "fa" | "en";
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"approve" | "reject">("approve");
  const [limitText, setLimitText] = useState(() =>
    suggestedCreditLimit(app.requestedAmount, app.monthlyIncome).toLocaleString(
      locale === "fa" ? "fa-IR" : "en-US",
    ),
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const decided = app.status === "approved" || app.status === "rejected";
  const suggested = suggestedCreditLimit(app.requestedAmount, app.monthlyIncome);

  async function decide() {
    setError("");
    const creditLimit = parseDigits(limitText);
    if (mode === "approve" && (!Number.isSafeInteger(creditLimit) || creditLimit <= 0)) {
      setError(t("limitInvalid"));
      return;
    }
    if (mode === "reject" && reason.trim().length < 3) {
      setError(t("reasonRequired"));
      return;
    }
    const body =
      mode === "approve"
        ? { action: "approve", creditLimit }
        : { action: "reject", reason: reason.trim() };
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/credit/${app.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(t("decisionFailed"));
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-credit-detail", app.id] });
      await queryClient.invalidateQueries({ queryKey: ["admin-credit"] });
    } finally {
      setSaving(false);
    }
  }

  if (decided) {
    return (
      <div className="mt-4 rounded-2xl bg-surface-muted p-4 text-sm">
        <p className="flex items-center gap-2 font-bold">
          {app.status === "approved" ? (
            <BadgeCheck className="h-5 w-5 text-teal" />
          ) : (
            <Ban className="h-5 w-5 text-red-600 dark:text-red-400" />
          )}
          {tc(`status.${app.status}`)}
        </p>
        {app.adminDecision?.creditLimit != null && (
          <p className="mt-2">
            {tc("approvedLimit")}: {formatMoney(app.adminDecision.creditLimit, locale)}
          </p>
        )}
        {app.adminDecision?.reason && (
          <p className="mt-2 text-muted">
            {tc("rejectedReason")}: {app.adminDecision.reason}
          </p>
        )}
        {app.adminDecision && (
          <p className="mt-2 text-xs text-muted">{formatDueDate(new Date(app.adminDecision.decidedAt), locale)}</p>
        )}
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="flex gap-2" role="group" aria-label={t("decisionTitle")}>
        {(["approve", "reject"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              mode === m ? "bg-teal text-teal-foreground" : "border border-border hover:bg-surface-muted"
            }`}
          >
            {t(m)}
          </button>
        ))}
      </div>

      {mode === "approve" ? (
        <div>
          <label className="block text-sm font-medium text-muted" htmlFor="ad-limit">
            {t("creditLimitInput")}
          </label>
          <input
            id="ad-limit"
            dir="ltr"
            inputMode="numeric"
            value={limitText}
            onChange={(e) => setLimitText(e.target.value)}
            className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-start text-foreground"
          />
          <p className="mt-1 text-xs text-muted">
            {t("suggestedLimit")}: {formatMoney(suggested, locale)} — {t("suggestedRule")}
          </p>
        </div>
      ) : (
        <div>
          <label className="block text-sm font-medium text-muted" htmlFor="ad-reason">
            {t("rejectReason")}
          </label>
          <textarea
            id="ad-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-foreground"
          />
        </div>
      )}

      {error && <p className="text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>}

      <button
        type="button"
        disabled={saving}
        onClick={() => void decide()}
        className="w-full rounded-xl bg-teal px-4 py-2.5 text-sm font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-60"
      >
        {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t("submitDecision")}
      </button>
    </div>
  );
}

export function AdminCreditDetail({ id }: { id: string }) {
  const t = useTranslations("AdminCredit");
  const tc = useTranslations("Credit");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();

  const { data, isLoading } = useQuery({
    queryKey: ["admin-credit-detail", id],
    queryFn: async () => {
      const res = await fetch(`/api/admin/credit/${id}`);
      if (!res.ok) throw new Error("load_failed");
      return (await res.json()) as { application: CreditApplication; userCreditLimit: number | null };
    },
  });
  const app = data?.application;

  if (isLoading || !app) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        {tc("loading")}
      </p>
    );
  }

  const suggested = suggestedCreditLimit(app.requestedAmount, app.monthlyIncome);
  const rows: [string, string][] = [
    [tc("fullName"), app.fullName],
    [tc("nationalId"), app.nationalId],
    [tc("birthDate"), app.birthDate],
    [t("phone"), app.phone],
    [tc("jobType"), app.jobType ? tc(`job.${app.jobType}`) : "—"],
    [tc("employer"), app.employer || "—"],
    [tc("monthlyIncome"), formatMoney(app.monthlyIncome, locale)],
    [tc("workExperienceYears"), String(app.workExperienceYears)],
    [tc("requestedAmount"), formatMoney(app.requestedAmount, locale)],
    [t("suggestedLimit"), formatMoney(suggested, locale)],
    [tc("statusTitle"), tc(`status.${app.status}`)],
    [t("submittedDate"), formatDueDate(new Date(app.submittedAt ?? app.updatedAt), locale)],
  ];

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <Link href="/admin/credit" className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal">
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
        {t("backToQueue")}
      </Link>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <section className="rounded-3xl border border-border bg-surface p-6 lg:col-span-3">
          <h2 className="font-bold">{t("applicantData")}</h2>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted">{label}</dt>
                <dd className="mt-0.5 font-semibold">{value}</dd>
              </div>
            ))}
          </dl>

          <h3 className="mt-6 font-bold">{tc("documents")}</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {app.documents.map((doc) => (
              <figure key={doc.id} className="rounded-2xl border border-border p-3">
                {doc.mime.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={doc.dataUrl} alt={doc.name} className="h-40 w-full rounded-xl object-cover" />
                ) : (
                  <span className="flex h-40 w-full items-center justify-center rounded-xl bg-surface-muted">
                    <FileText className="h-10 w-10 text-muted" />
                  </span>
                )}
                <figcaption className="mt-2 truncate text-xs text-muted">
                  {tc(`docKind.${doc.kind}`)} — {doc.name}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="rounded-3xl border border-border bg-surface p-6 lg:col-span-2">
          <h2 className="font-bold">{t("decisionTitle")}</h2>
          <DecisionPanel key={app.status} app={app} />
        </section>
      </div>
    </motion.div>
  );
}
