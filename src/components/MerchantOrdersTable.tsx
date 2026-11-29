"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { DataTable, type DataTableColumn } from "./DataTable";
import type { OrderRowData } from "./OrderRows";
import { OrderStatusChip } from "./StatusChip";

export function MerchantOrdersTable({ rows }: { rows: OrderRowData[] }) {
  const t = useTranslations("MerchantPanel");
  const to = useTranslations("Orders");
  const locale = useLocale() as "fa" | "en";

  const columns: DataTableColumn<OrderRowData>[] = [
    {
      key: "createdAt",
      header: t("orderDate"),
      accessor: (r) => r.createdAt,
      render: (r) => formatDueDate(new Date(r.createdAt), locale),
    },
    { key: "product", header: t("product"), accessor: (r) => r.productName },
    { key: "customer", header: t("customer"), accessor: (r) => r.customerPhone, render: (r) => <span dir="ltr">{r.customerPhone}</span> },
    {
      key: "totalPrice",
      header: t("totalPrice"),
      accessor: (r) => r.totalPrice,
      render: (r) => formatMoney(r.totalPrice, locale),
    },
    {
      key: "share",
      header: t("merchantShare"),
      accessor: (r) => r.merchantShare,
      render: (r) => formatMoney(r.merchantShare, locale),
    },
    {
      key: "status",
      header: t("status"),
      accessor: (r) => r.status,
      render: (r) => <OrderStatusChip status={r.status} label={to(`status.${r.status}`)} />,
    },
  ];

  return <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} emptyText={t("ordersEmpty")} />;
}
