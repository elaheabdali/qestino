import { getTranslations, setRequestLocale } from "next-intl/server";
import { MerchantSubscriptionView, type SubscriptionOverviewData } from "@/components/MerchantSubscriptionView";
import { getSession } from "@/server/auth";
import { ownMerchant } from "@/server/settlements";
import { getSubscriptionOverview } from "@/server/subscriptions";

/**
 * Merchant subscription page. The overview is evaluated lazily on
 * this read — an overdue subscription auto-renews or expires here,
 * before anything is rendered.
 */
export default async function MerchantSubscriptionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ payment?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { payment } = await searchParams;
  const t = await getTranslations("Subscription");
  const tm = await getTranslations("MerchantPanel");
  const session = await getSession();
  const merchant = session ? await ownMerchant(session.userId) : undefined;

  if (!merchant) {
    return (
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-2 text-sm text-muted">{tm("noMerchant")}</p>
      </div>
    );
  }

  const overview = await getSubscriptionOverview(merchant.id, new Date());
  const data: SubscriptionOverviewData = {
    merchant: { id: merchant.id, nameFa: merchant.nameFa, nameEn: merchant.nameEn },
    subscription: overview.subscription ?? null,
    plans: overview.plans,
    previews: overview.previews,
    history: overview.history,
    availableBalance: overview.availableBalance,
  };

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      <div className="mt-6">
        <MerchantSubscriptionView initial={data} payment={payment} />
      </div>
    </div>
  );
}
