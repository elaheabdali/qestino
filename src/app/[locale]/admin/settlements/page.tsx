import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminSettlementsView, type MerchantSettlementRow } from "@/components/AdminSettlementsView";
import { getMerchantFinance } from "@/server/settlements";
import { store } from "@/server/store";

/** Admin settlements: per-merchant pending totals + payout approval queue. */
export default async function AdminSettlementsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("AdminOps");
  const merchants: MerchantSettlementRow[] = [];
  for (const m of await store.listMerchants()) {
    const finance = await getMerchantFinance(m.id);
    merchants.push({
      id: m.id,
      name: l === "fa" ? m.nameFa : m.nameEn,
      pendingTotal: finance.pendingSettlement,
      availableBalance: finance.availableBalance,
    });
  }
  const payouts = await store.listPayoutRequests();

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("settlementsTitle")}</h1>
      <p className="mt-1 text-sm text-muted">{t("settlementsSubtitle")}</p>
      <div className="mt-6">
        <AdminSettlementsView merchants={merchants} payouts={payouts} />
      </div>
    </div>
  );
}
