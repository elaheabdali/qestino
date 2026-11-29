"use client";

import { BadgeCheck, Ban, FileEdit, Hourglass, SearchCheck } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import type { CreditApplication } from "@/lib/credit";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";

const FLOW = [
  { key: "draft", icon: FileEdit },
  { key: "submitted", icon: Hourglass },
  { key: "under_review", icon: SearchCheck },
] as const;

function flowIndex(status: CreditApplication["status"]): number {
  switch (status) {
    case "draft":
      return 0;
    case "submitted":
      return 1;
    case "under_review":
      return 2;
    default:
      return 3; // approved / rejected: all flow steps complete
  }
}

/** Application status timeline: draft -> submitted -> under_review -> decision. */
export function CreditStatus({ application }: { application: CreditApplication }) {
  const t = useTranslations("Credit");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const current = flowIndex(application.status);
  const decided = application.status === "approved" || application.status === "rejected";

  return (
    <div className="rounded-3xl border border-border bg-surface p-6">
      <h2 className="text-lg font-bold">{t("statusTitle")}</h2>
      <p className="mt-1 text-sm text-muted">
        {t("submittedOn")}: {formatDueDate(new Date(application.submittedAt ?? application.updatedAt), locale)}
      </p>

      <ol className="mt-6 space-y-0">
        {FLOW.map((step, i) => {
          const done = i < current || decided;
          const active = i === current && !decided;
          return (
            <li key={step.key} className="relative flex gap-3 pb-6 last:pb-0">
              {i < FLOW.length - 1 && (
                <span className={`absolute start-[15px] top-8 h-[calc(100%-24px)] w-0.5 ${done ? "bg-teal" : "bg-border"}`} />
              )}
              <motion.span
                initial={reduceMotion ? false : { scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: reduceMotion ? 0 : i * 0.1 }}
                className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                  done || active ? "border-teal bg-teal text-teal-foreground" : "border-border bg-background text-muted"
                }`}
              >
                <step.icon className="h-4 w-4" />
              </motion.span>
              <div>
                <p className={`text-sm font-semibold ${active ? "text-teal" : ""}`}>{t(`status.${step.key}`)}</p>
                {active && <p className="mt-0.5 text-xs text-muted">{t("statusInProgress")}</p>}
              </div>
            </li>
          );
        })}
        {decided && (
          <motion.li
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative flex gap-3"
          >
            <span
              className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                application.status === "approved" ? "bg-teal text-teal-foreground" : "bg-red-600 text-white"
              }`}
            >
              {application.status === "approved" ? <BadgeCheck className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
            </span>
            <div>
              <p className="text-sm font-semibold">{t(`status.${application.status}`)}</p>
              {application.status === "approved" && application.adminDecision?.creditLimit != null && (
                <p className="mt-0.5 text-sm text-teal">
                  {t("approvedLimit")}: {formatMoney(application.adminDecision.creditLimit, locale)}
                </p>
              )}
              {application.status === "rejected" && application.adminDecision?.reason && (
                <p className="mt-0.5 text-sm text-muted">
                  {t("rejectedReason")}: {application.adminDecision.reason}
                </p>
              )}
            </div>
          </motion.li>
        )}
      </ol>

      <dl className="mt-6 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted">{t("fullName")}</dt>
          <dd className="mt-0.5 font-semibold">{application.fullName}</dd>
        </div>
        <div>
          <dt className="text-muted">{t("requestedAmount")}</dt>
          <dd className="mt-0.5 font-semibold">{formatMoney(application.requestedAmount, locale)}</dd>
        </div>
        <div>
          <dt className="text-muted">{t("monthlyIncome")}</dt>
          <dd className="mt-0.5 font-semibold">{formatMoney(application.monthlyIncome, locale)}</dd>
        </div>
        <div>
          <dt className="text-muted">{t("documents")}</dt>
          <dd className="mt-0.5 font-semibold">
            {application.documents.map((d) => t(`docKind.${d.kind}`)).join("، ")}
          </dd>
        </div>
      </dl>
    </div>
  );
}
