import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { MoneyCountUp } from "@/components/MoneyCountUp";
import { getSession } from "@/server/auth";
import { getMerchantFinance, ownMerchant } from "@/server/settlements";

/**
 * Merchant overview — every figure is DERIVED from the ledger and the
 * merchant's orders (Phase 5): gross sales, the share still pending
 * settlement, the settled balance available for payout, and the
 * commission booked on the merchant's orders. Nothing is stored.
 */
export default async function MerchantHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("MerchantPanel");
  const session = await getSession();
  const merchant = session ? ownMerchant(session.userId) : undefined;

  if (!merchant) {
    return (
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-2 text-sm text-muted">{t("noMerchant")}</p>
      </div>
    );
  }

  const finance = getMerchantFinance(merchant.id);
  const cards = [
    { label: t("totalSales"), value: finance.totalSales },
    { label: t("pendingSettlement"), value: finance.pendingSettlement },
    { label: t("availableBalance"), value: finance.availableBalance },
    { label: t("commissionPaid"), value: finance.commissionPaid },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{l === "fa" ? merchant.nameFa : merchant.nameEn}</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-3xl border border-border bg-surface p-5">
            <p className="text-sm text-muted">{card.label}</p>
            <p className="mt-2 text-2xl font-bold">
              <MoneyCountUp value={card.value} locale={l} />
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
