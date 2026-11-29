"use client";

import { CheckCircle2, Loader2, Play, XCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { formatMoney } from "@/lib/money";
import type { ReconReport } from "@/server/reconciliation";

/**
 * Reconciliation page: summary cards per invariant check plus the
 * flagged-items table (entity, expected vs actual). "Run" re-executes
 * the checker against the live store via the admin API.
 */
export function ReconciliationView({ initialReport }: { initialReport: ReconReport }) {
  const t = useTranslations("AdminOps");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const [report, setReport] = useState(initialReport);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/reconciliation");
      if (res.ok) {
        const data = (await res.json()) as { report: ReconReport };
        setReport(data.report);
      }
    } finally {
      setBusy(false);
    }
  }

  function fmt(value: number | string): string {
    return typeof value === "number" ? formatMoney(value, locale) : value;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void run()}
          className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-teal-foreground transition enabled:hover:opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {t("reconRun")}
        </button>
        <span className={`inline-flex items-center gap-1.5 text-sm font-bold ${report.allPassed ? "text-teal" : "text-accent"}`}>
          {report.allPassed ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {report.allPassed ? t("reconAllPassed") : t("reconHasFlags")}
        </span>
        <span className="text-xs text-muted">
          {t("reconRanAt")}: <span dir="ltr">{report.ranAt}</span>
        </span>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {report.checks.map((check, i) => (
          <motion.div
            key={check.id}
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : i * 0.05, duration: 0.3 }}
            className="rounded-3xl border border-border bg-surface p-5"
          >
            <p className="flex items-center gap-2 font-bold">
              {check.passed ? <CheckCircle2 className="h-5 w-5 text-teal" /> : <XCircle className="h-5 w-5 text-accent" />}
              {t(`reconCheck.${check.id}`)}
            </p>
            <p className="mt-1 text-sm text-muted">{t(`reconCheckDesc.${check.id}`)}</p>
            <p className="mt-2 text-sm font-semibold">
              {check.passed ? t("reconPass") : t("reconFlagged", { count: check.flagged.length })}
            </p>
          </motion.div>
        ))}
      </div>

      {report.checks.some((c) => c.flagged.length > 0) && (
        <div className="mt-6 overflow-x-auto rounded-3xl border border-border bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-start">
                <th className="px-4 py-3 font-semibold text-muted">{t("reconCheckColumn")}</th>
                <th className="px-4 py-3 font-semibold text-muted">{t("reconEntity")}</th>
                <th className="px-4 py-3 font-semibold text-muted">{t("reconExpected")}</th>
                <th className="px-4 py-3 font-semibold text-muted">{t("reconActual")}</th>
                <th className="px-4 py-3 font-semibold text-muted">{t("reconDetail")}</th>
              </tr>
            </thead>
            <tbody>
              {report.checks.flatMap((check) =>
                check.flagged.map((flag, i) => (
                  <tr key={`${check.id}-${i}`} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">{t(`reconCheck.${check.id}`)}</td>
                    <td className="px-4 py-3">
                      <span dir="ltr" className="text-xs">
                        {flag.entityType}:{flag.entityId}
                      </span>
                    </td>
                    <td className="px-4 py-3">{fmt(flag.expected)}</td>
                    <td className="px-4 py-3">{fmt(flag.actual)}</td>
                    <td className="px-4 py-3 text-muted">{flag.detail}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
