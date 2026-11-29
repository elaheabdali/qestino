"use client";

import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { buildSchedule, formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { useCalculatorStore } from "@/lib/ui-store";

const MONTH_OPTIONS = [3, 6, 12];

export function Calculator() {
  const t = useTranslations("Calculator");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const { amount, months, downPaymentPercent, setAmount, setMonths, setDownPaymentPercent } =
    useCalculatorStore();

  const schedule = useMemo(() => {
    try {
      return buildSchedule({ principal: Math.max(amount, 1), downPaymentPercent, months });
    } catch {
      return undefined;
    }
  }, [amount, downPaymentPercent, months]);

  return (
    <section id="calculator" className="rounded-3xl border border-border bg-surface p-6 shadow-sm">
      <h2 className="text-xl font-bold">{t("title")}</h2>

      <label className="mt-6 block text-sm font-medium text-muted" htmlFor="calc-amount">
        {t("amount")}
      </label>
      <input
        id="calc-amount"
        type="number"
        min={1_000_000}
        step={500_000}
        value={amount}
        onChange={(e) => setAmount(Number(e.target.value))}
        className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-foreground"
      />
      <input
        type="range"
        min={1_000_000}
        max={100_000_000}
        step={500_000}
        value={amount}
        onChange={(e) => setAmount(Number(e.target.value))}
        aria-label={t("amount")}
        className="mt-3 w-full accent-[#0e7c7b]"
      />

      <div className="mt-5">
        <span className="text-sm font-medium text-muted">{t("months")}</span>
        <div className="mt-2 flex gap-2" role="group" aria-label={t("months")}>
          {MONTH_OPTIONS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMonths(m)}
              aria-pressed={months === m}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                months === m
                  ? "bg-teal text-teal-foreground"
                  : "border border-border bg-background text-foreground hover:bg-surface-muted"
              }`}
            >
              {t("monthsValue", { count: m })}
            </button>
          ))}
        </div>
      </div>

      <label className="mt-5 block text-sm font-medium text-muted" htmlFor="calc-down">
        {t("downPayment")}: {downPaymentPercent}٪
      </label>
      <input
        id="calc-down"
        type="range"
        min={0}
        max={50}
        step={5}
        value={downPaymentPercent}
        onChange={(e) => setDownPaymentPercent(Number(e.target.value))}
        className="mt-2 w-full accent-[#e3a008]"
      />

      {schedule && (
        <div className="mt-6 space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-2xl bg-surface-muted p-3">
              <p className="text-muted">{t("perInstallment")}</p>
              <p data-testid="per-installment" className="mt-1 text-base font-bold text-teal">
                {formatMoney(schedule.installments[0].amount, locale)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface-muted p-3">
              <p className="text-muted">{t("fee")}</p>
              <p className="mt-1 text-base font-bold">{formatMoney(schedule.serviceFee, locale)}</p>
            </div>
            <div className="rounded-2xl bg-surface-muted p-3">
              <p className="text-muted">{t("downPaymentAmount")}</p>
              <p className="mt-1 text-base font-bold">{formatMoney(schedule.downPayment, locale)}</p>
            </div>
            <div className="rounded-2xl bg-surface-muted p-3">
              <p className="text-muted">{t("total")}</p>
              <p className="mt-1 text-base font-bold">
                {formatMoney(schedule.downPayment + schedule.financedTotal, locale)}
              </p>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold">{t("schedule")}</h3>
            <ul className="mt-2 divide-y divide-border rounded-2xl border border-border">
              {schedule.installments.map((inst, i) => (
                <motion.li
                  key={inst.index}
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: reduceMotion ? 0 : i * 0.04, duration: 0.25 }}
                  className="flex items-center justify-between px-4 py-2.5 text-sm"
                >
                  <span>{t("installment", { index: inst.index })}</span>
                  <span className="text-muted">{formatDueDate(inst.dueDate, locale)}</span>
                  <span className="font-semibold">{formatMoney(inst.amount, locale)}</span>
                </motion.li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
