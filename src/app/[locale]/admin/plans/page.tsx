import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPlansView, type AdminSubscriptionRow } from "@/components/AdminPlansView";
import { evaluateSubscription } from "@/server/subscriptions";
import { store } from "@/server/store";

/**
 * Admin plans: plan editing + merchant subscription overview.
 * Subscriptions are evaluated lazily for this read, exactly as the
 * merchant's own panel read would.
 */
export default async function AdminPlansPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Subscription");
  const now = new Date();
  const subscriptions: AdminSubscriptionRow[] = [];
  for (const merchant of await store.listMerchants()) {
    subscriptions.push({
      merchant: { id: merchant.id, nameFa: merchant.nameFa, nameEn: merchant.nameEn },
      subscription: (await evaluateSubscription(merchant.id, now)) ?? null,
    });
  }
  const plans = await store.listPlans();

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("admin.title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("admin.subtitle")}</p>
      <div className="mt-6">
        <AdminPlansView plans={plans} subscriptions={subscriptions} />
      </div>
    </div>
  );
}
