import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminLedgerTable } from "@/components/AdminLedgerTable";
import type { LedgerRowData } from "@/components/LedgerRows";
import { store } from "@/server/store";

/** Admin ledger explorer: every entry, filterable, with CSV export. */
export default async function AdminLedgerPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("AdminOps");
  const rows: LedgerRowData[] = (await store.listLedgerEntries()).map((e) => ({
    id: e.id,
    createdAt: e.createdAt,
    accountId: e.accountId,
    accountType: e.accountId.split(":")[0],
    direction: e.direction,
    amount: e.amount,
    status: e.status,
    refType: e.refType,
    refId: e.refId,
    idempotencyKey: e.idempotencyKey,
    settlementId: e.settlementId,
  }));

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("ledgerTitle")}</h1>
      <p className="mt-1 text-sm text-muted">{t("ledgerSubtitle")}</p>
      <div className="mt-6">
        <AdminLedgerTable rows={rows} />
      </div>
    </div>
  );
}
