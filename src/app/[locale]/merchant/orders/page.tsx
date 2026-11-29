import { Download } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { MerchantOrdersTable } from "@/components/MerchantOrdersTable";
import { getSession } from "@/server/auth";
import { listOrderRows } from "@/server/order-rows";
import { ownMerchant } from "@/server/settlements";

/** Merchant orders — only this merchant's own orders, in the shared DataTable. */
export default async function MerchantOrdersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("MerchantPanel");
  const session = await getSession();
  const merchant = session ? await ownMerchant(session.userId) : undefined;
  const rows = merchant ? await listOrderRows(l, merchant.id) : [];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("ordersTitle")}</h1>
          <p className="mt-1 text-sm text-muted">{t("ordersSubtitle")}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV file download from an API route, not page navigation */}
        <a
          href="/api/merchant/export/orders"
          className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2 text-sm font-bold text-teal-foreground transition hover:opacity-90"
        >
          <Download className="h-4 w-4" />
          {t("exportCsv")}
        </a>
      </div>
      <div className="mt-6">
        <MerchantOrdersTable rows={rows} />
      </div>
    </div>
  );
}
