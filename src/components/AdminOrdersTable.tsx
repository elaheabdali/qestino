"use client";

import { Loader2, RotateCcw, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { DataTable, type DataTableColumn } from "./DataTable";
import type { OrderRowData } from "./OrderRows";
import { OrderStatusChip } from "./StatusChip";

/**
 * Admin orders table: URL-synced sorting/pagination, row selection
 * with a bulk "settle merchant share" action, and a per-order refund
 * flow guarded by a confirm modal that shows the full breakdown
 * (computed on the server) before anything executes.
 */
export function AdminOrdersTable({ rows }: { rows: OrderRowData[] }) {
  const t = useTranslations("AdminOps");
  const to = useTranslations("Orders");
  const locale = useLocale() as "fa" | "en";
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [refundTarget, setRefundTarget] = useState<OrderRowData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const columns: DataTableColumn<OrderRowData>[] = [
    {
      key: "createdAt",
      header: t("orderDate"),
      accessor: (r) => r.createdAt,
      render: (r) => formatDueDate(new Date(r.createdAt), locale),
    },
    { key: "product", header: t("product"), accessor: (r) => r.productName },
    { key: "merchant", header: t("merchant"), accessor: (r) => r.merchantName },
    { key: "customer", header: t("customer"), accessor: (r) => r.customerPhone, render: (r) => <span dir="ltr">{r.customerPhone}</span> },
    { key: "totalPrice", header: t("totalPrice"), accessor: (r) => r.totalPrice, render: (r) => formatMoney(r.totalPrice, locale) },
    { key: "share", header: t("merchantShare"), accessor: (r) => r.merchantShare, render: (r) => formatMoney(r.merchantShare, locale) },
    {
      key: "shareState",
      header: t("shareState"),
      accessor: (r) => r.merchantShareState,
      render: (r) => t(`shareStateValue.${r.merchantShareState}`),
    },
    { key: "status", header: t("status"), accessor: (r) => r.status, render: (r) => <OrderStatusChip status={r.status} label={to(`status.${r.status}`)} /> },
  ];

  async function settleSelected(selected: OrderRowData[]) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/settlements/settle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderIds: selected.map((r) => r.id) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "failed");
      router.refresh();
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function executeRefund() {
    if (!refundTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${refundTarget.id}/refund`, { method: "POST" });
      if (!res.ok) throw new Error("failed");
      setRefundTarget(null);
      router.refresh();
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  const breakdown = refundTarget?.refund;

  return (
    <div>
      {error && <p className="mb-4 rounded-2xl border border-border bg-surface p-3 text-sm text-accent">{error}</p>}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        emptyText={t("ordersEmpty")}
        urlSync
        selectable
        bulkActions={[
          {
            id: "settle",
            label: busy ? t("working") : t("settleSelected"),
            onAction: (selected) => void settleSelected(selected),
            disabledReason: (selected) =>
              selected.some((r) => r.merchantShareState === "pending") ? null : t("nothingPendingSelected"),
          },
        ]}
        rowActions={(r) =>
          r.status === "active" ? (
            <button
              type="button"
              onClick={() => setRefundTarget(r)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-bold transition hover:bg-surface-muted"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t("refund")}
            </button>
          ) : null
        }
      />

      <AnimatePresence>
        {refundTarget && breakdown && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={t("refundTitle")}
          >
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.96, y: 12 }}
              className="w-full max-w-md rounded-3xl border border-border bg-surface p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-bold">{t("refundTitle")}</h2>
                <button type="button" onClick={() => setRefundTarget(null)} aria-label={t("close")} className="text-muted transition hover:text-foreground">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="mt-1 text-sm text-muted">{refundTarget.productName}</p>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted">{t("refundDownPayment")}</dt>
                  <dd className="font-semibold">{formatMoney(breakdown.downPayment, locale)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{t("refundPaidInstallments")}</dt>
                  <dd className="font-semibold">{formatMoney(breakdown.paidInstallments, locale)}</dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2">
                  <dt className="font-bold">{t("refundWalletCredit")}</dt>
                  <dd className="font-bold text-teal">{formatMoney(breakdown.walletCredit, locale)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{t("refundPenaltiesKept")}</dt>
                  <dd className="font-semibold">{formatMoney(breakdown.penaltiesKept, locale)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{t("refundMerchantShare")}</dt>
                  <dd className="font-semibold">
                    {formatMoney(breakdown.merchantShare, locale)} · {t(`shareStateValue.${breakdown.merchantShareState}`)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{t("refundPlatformFee")}</dt>
                  <dd className="font-semibold">
                    {formatMoney(breakdown.platformFee, locale)} · {t(`shareStateValue.${breakdown.platformFeeState}`)}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 rounded-xl bg-surface-muted p-3 text-xs text-muted">{t("refundModelNote")}</p>
              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void executeRefund()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground transition enabled:hover:opacity-90 disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t("refundConfirm")}
                </button>
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="rounded-xl border border-border px-4 py-2.5 text-sm font-bold transition hover:bg-surface-muted"
                >
                  {t("cancel")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
