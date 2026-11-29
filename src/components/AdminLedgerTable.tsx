"use client";

import { Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { DataTable, type DataTableColumn } from "./DataTable";
import type { LedgerRowData } from "./LedgerRows";

const ACCOUNT_TYPES = ["all", "wallet", "credit", "merchant", "platform"] as const;
const REF_TYPES = ["all", "wallet_topup", "order", "installment", "penalty", "refund", "payout"] as const;
const STATUSES = ["all", "pending", "settled", "failed", "refunded"] as const;

const selectClass = "rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground";

/**
 * Admin ledger explorer: client-side filters (account type, ref type,
 * status, date range) over the fetched entries, the shared DataTable
 * for sorting/pagination, and a CSV export of the full ledger.
 */
export function AdminLedgerTable({ rows }: { rows: LedgerRowData[] }) {
  const t = useTranslations("AdminOps");
  const tw = useTranslations("Wallet");
  const locale = useLocale() as "fa" | "en";
  const [accountType, setAccountType] = useState<string>("all");
  const [refType, setRefType] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (accountType !== "all" && r.accountType !== accountType) return false;
        if (refType !== "all" && r.refType !== refType) return false;
        if (status !== "all" && r.status !== status) return false;
        const day = r.createdAt.slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      }),
    [rows, accountType, refType, status, from, to],
  );

  const columns: DataTableColumn<LedgerRowData>[] = [
    { key: "createdAt", header: t("date"), accessor: (r) => r.createdAt, render: (r) => formatDueDate(new Date(r.createdAt), locale) },
    { key: "account", header: t("account"), accessor: (r) => r.accountId, render: (r) => <span dir="ltr" className="text-xs">{r.accountId}</span> },
    { key: "direction", header: t("direction"), accessor: (r) => r.direction, render: (r) => tw(`direction.${r.direction}`) },
    { key: "amount", header: t("amount"), accessor: (r) => r.amount, render: (r) => formatMoney(r.amount, locale) },
    { key: "status", header: t("entryStatus"), accessor: (r) => r.status, render: (r) => tw(`status.${r.status}`) },
    { key: "refType", header: t("refType"), accessor: (r) => r.refType, render: (r) => tw(`refType.${r.refType}`) },
    { key: "key", header: t("idempotencyKey"), accessor: (r) => r.idempotencyKey, render: (r) => <span dir="ltr" className="text-xs">{r.idempotencyKey}</span> },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          {t("accountType")}
          <select value={accountType} onChange={(e) => setAccountType(e.target.value)} className={selectClass}>
            {ACCOUNT_TYPES.map((v) => (
              <option key={v} value={v}>
                {t(`accountTypeValue.${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          {t("refType")}
          <select value={refType} onChange={(e) => setRefType(e.target.value)} className={selectClass}>
            {REF_TYPES.map((v) => (
              <option key={v} value={v}>
                {v === "all" ? t("all") : tw(`refType.${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          {t("entryStatus")}
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
            {STATUSES.map((v) => (
              <option key={v} value={v}>
                {v === "all" ? t("all") : tw(`status.${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          {t("dateFrom")}
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={selectClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          {t("dateTo")}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={selectClass} />
        </label>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV file download from an API route, not page navigation */}
        <a
          href="/api/admin/export/ledger"
          className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2 text-sm font-bold text-teal-foreground transition hover:opacity-90"
        >
          <Download className="h-4 w-4" />
          {t("exportCsv")}
        </a>
      </div>
      <DataTable rows={filtered} columns={columns} rowKey={(r) => r.id} emptyText={t("ledgerEmpty")} />
    </div>
  );
}
