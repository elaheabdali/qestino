import { Download } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AdminOrdersTable } from "@/components/AdminOrdersTable";
import { listOrderRows } from "@/server/order-rows";

/** Admin orders: shared DataTable (URL-synced), bulk settlement, refunds. */
export default async function AdminOrdersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("AdminOps");
  const rows = await listOrderRows(l);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("ordersTitle")}</h1>
          <p className="mt-1 text-sm text-muted">{t("ordersSubtitle")}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV file download from an API route, not page navigation */}
        <a
          href="/api/admin/export/orders"
          className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2 text-sm font-bold text-teal-foreground transition hover:opacity-90"
        >
          <Download className="h-4 w-4" />
          {t("exportCsv")}
        </a>
      </div>
      <div className="mt-6">
        <Suspense>
          <AdminOrdersTable rows={rows} />
        </Suspense>
      </div>
    </div>
  );
}
