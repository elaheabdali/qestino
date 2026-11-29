"use client";

import { AlarmClock, CheckCircle2, CircleDollarSign, History } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import type { InstallmentState } from "@/lib/orders";
import { InstallmentPayActions } from "./InstallmentPayActions";
import { ProductImage } from "./ProductImage";

export interface InstallmentRowData {
  orderId: string;
  index: number;
  ofTotal: number;
  productName: string;
  productIcon: string;
  productSeed: string;
  productImageUrl?: string;
  merchantName: string;
  amount: number;
  dueDate: string;
  state: InstallmentState;
  penalty: number;
  daysUntilDue: number;
  paidAt?: string;
  paidAmount?: number;
  penaltyPaid?: number;
  paidMethod?: string;
}

export interface HistoryRowData {
  id: string;
  kind: "installment" | "penalty";
  amount: number;
  createdAt: string;
}

const STATE_STYLES: Record<InstallmentState, string> = {
  paid: "bg-teal text-teal-foreground",
  overdue: "bg-accent text-accent-foreground",
  due_soon: "bg-accent text-accent-foreground",
  upcoming: "bg-surface-muted text-muted",
};

/**
 * The unified installments list + payment history. All state shown
 * here (overdue, accrued penalty) was derived server-side at read
 * time; this component only renders it, with Motion entrances.
 */
export function InstallmentsView({
  rows,
  history,
  locale,
  filteredEmptyLabel,
}: {
  rows: InstallmentRowData[];
  history: HistoryRowData[];
  locale: "fa" | "en";
  filteredEmptyLabel: string;
}) {
  const t = useTranslations("Installments");
  const reduce = useReducedMotion();

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-border bg-surface p-5">
        {rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">{filteredEmptyLabel}</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row, i) => (
              <motion.li
                key={`${row.orderId}:${row.index}`}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: Math.min(i * 0.04, 0.4) }}
                className="py-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <ProductImage
                      product={{ icon: row.productIcon, id: row.productSeed, imageUrl: row.productImageUrl }}
                      alt={row.productName}
                      variant="thumb"
                    />
                    <div>
                    <p className="font-bold">
                      {row.productName}
                      <span className="ms-2 text-xs font-semibold text-muted">
                        {t("installmentOf", { index: row.index, total: row.ofTotal })} · {row.merchantName}
                      </span>
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      <span>
                        {t("dueDate")}: {formatDueDate(new Date(row.dueDate), locale)}
                      </span>
                      {row.state === "overdue" && (
                        <span className="flex items-center gap-1 font-semibold text-accent">
                          <AlarmClock className="h-3.5 w-3.5" />
                          {t("nextDueOverdue", { days: Math.abs(row.daysUntilDue) })}
                        </span>
                      )}
                      {row.state === "due_soon" &&
                        (row.daysUntilDue === 0 ? (
                          <span className="font-semibold text-accent">{t("nextDueToday")}</span>
                        ) : (
                          <span className="font-semibold text-accent">{t("nextDueIn", { days: row.daysUntilDue })}</span>
                        ))}
                      {row.state === "paid" && row.paidAt && (
                        <span className="flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-teal" />
                          {formatDueDate(new Date(row.paidAt), locale)}
                          {row.paidMethod ? ` · ${t(`method.${row.paidMethod}`)}` : ""}
                        </span>
                      )}
                    </p>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATE_STYLES[row.state]}`}>
                    {t(`state.${row.state}`)}
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm">
                    <span className="font-extrabold">{formatMoney(row.state === "paid" ? (row.paidAmount ?? row.amount) : row.amount, locale)}</span>
                    {row.state !== "paid" && row.penalty > 0 && (
                      <span className="ms-2 text-xs font-semibold text-accent">
                        + {t("penalty")}: {formatMoney(row.penalty, locale)} → {t("totalDue")}:{" "}
                        {formatMoney(row.amount + row.penalty, locale)}
                      </span>
                    )}
                    {row.state === "paid" && (row.penaltyPaid ?? 0) > 0 && (
                      <span className="ms-2 text-xs text-muted">
                        ({t("penalty")}: {formatMoney(row.penaltyPaid ?? 0, locale)})
                      </span>
                    )}
                  </p>
                  {row.state !== "paid" && <InstallmentPayActions orderId={row.orderId} index={row.index} />}
                </div>
              </motion.li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-3xl border border-border bg-surface p-5">
        <h2 className="flex items-center gap-2 font-bold">
          <History className="h-5 w-5 text-teal" />
          {t("historyTitle")}
        </h2>
        {history.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("historyEmpty")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {history.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="flex items-center gap-2.5">
                  <CircleDollarSign className={`h-5 w-5 shrink-0 ${entry.kind === "penalty" ? "text-accent" : "text-teal"}`} />
                  <span>
                    <span className="block font-semibold">{t(`history.${entry.kind}`)}</span>
                    <span className="block text-xs text-muted">{formatDueDate(new Date(entry.createdAt), locale)}</span>
                  </span>
                </span>
                <span className="font-bold">{formatMoney(entry.amount, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
