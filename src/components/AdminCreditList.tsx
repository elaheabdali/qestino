"use client";

import { useQuery } from "@tanstack/react-query";
import { Eye, Loader2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { CreditStatus } from "@/lib/credit";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";

interface ApplicationSummary {
  id: string;
  phone: string;
  fullName: string;
  requestedAmount: number;
  monthlyIncome: number;
  status: CreditStatus;
  submittedAt?: string;
  updatedAt: string;
  documentCount: number;
}

const FILTERS: (CreditStatus | "all")[] = ["all", "submitted", "under_review", "approved", "rejected"];

export function AdminCreditList() {
  const t = useTranslations("AdminCredit");
  const tc = useTranslations("Credit");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const status = (searchParams.get("status") as CreditStatus | null) ?? undefined;
  const activeFilter: CreditStatus | "all" = status ?? "all";

  const { data, isLoading } = useQuery({
    queryKey: ["admin-credit", activeFilter],
    queryFn: async () => {
      const qs = activeFilter === "all" ? "" : `?status=${activeFilter}`;
      const res = await fetch(`/api/admin/credit${qs}`);
      if (!res.ok) throw new Error("load_failed");
      return (await res.json()) as { applications: ApplicationSummary[] };
    },
  });

  function setFilter(filter: CreditStatus | "all") {
    const params = new URLSearchParams(searchParams.toString());
    if (filter === "all") params.delete("status");
    else params.set("status", filter);
    router.replace(`${pathname}${params.toString() ? `?${params}` : ""}`, { scroll: false });
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("filterByStatus")}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={activeFilter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
              activeFilter === f
                ? "bg-teal text-teal-foreground"
                : "border border-border bg-surface text-foreground hover:bg-surface-muted"
            }`}
          >
            {f === "all" ? t("all") : tc(`status.${f}`)}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tc("loading")}
        </p>
      ) : !data || data.applications.length === 0 ? (
        <p className="mt-6 rounded-3xl border border-border bg-surface p-8 text-center text-sm text-muted">{t("empty")}</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-3xl border border-border bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-start text-muted">
                <th className="px-4 py-3 text-start font-medium">{t("applicant")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("phone")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("requested")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("income")}</th>
                <th className="px-4 py-3 text-start font-medium">{tc("statusTitle")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("submittedDate")}</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {data.applications.map((app, i) => (
                <motion.tr
                  key={app.id}
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: reduceMotion ? 0 : i * 0.04 }}
                  className="border-b border-border last:border-0 hover:bg-surface-muted/60"
                >
                  <td className="px-4 py-3 font-semibold">{app.fullName}</td>
                  <td className="px-4 py-3" dir="ltr">{app.phone}</td>
                  <td className="px-4 py-3">{formatMoney(app.requestedAmount, locale)}</td>
                  <td className="px-4 py-3">{formatMoney(app.monthlyIncome, locale)}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex rounded-full bg-surface-muted px-2.5 py-1 text-xs font-semibold text-foreground">
                      {tc(`status.${app.status}`)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {formatDueDate(new Date(app.submittedAt ?? app.updatedAt), locale)}
                  </td>
                  <td className="px-4 py-3">
                    <a
                      href={`/${locale}/admin/credit/${app.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold transition hover:bg-surface-muted"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {t("review")}
                    </a>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
