import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ShopGrid } from "@/components/ShopGrid";
import { ShopSkeleton } from "@/components/Skeleton";
import { SiteHeader } from "@/components/SiteHeader";
import { store } from "@/server/store";

/**
 * Merchant sections: each merchant's product list used to be awaited
 * one after another (Phase 8) — they are independent, so they are
 * fetched concurrently, and the section streams in under Suspense
 * while the page shell renders immediately.
 */
async function ShopSections() {
  const merchantList = await store.listMerchants();
  const perMerchant = await Promise.all(
    merchantList.map(async (merchant) => ({ merchant, products: await store.listProducts(merchant.id) })),
  );
  const data = perMerchant.filter((d) => d.products.length > 0);
  return <ShopGrid data={data} />;
}

export default async function ShopPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Shop");

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-extrabold">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t("subtitle")}</p>
        <Suspense fallback={<ShopSkeleton sectionsOnly />}>
          <ShopSections />
        </Suspense>
      </main>
    </div>
  );
}
