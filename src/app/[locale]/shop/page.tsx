import { getTranslations, setRequestLocale } from "next-intl/server";
import { ShopGrid } from "@/components/ShopGrid";
import { SiteHeader } from "@/components/SiteHeader";
import { store } from "@/server/store";

export default async function ShopPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Shop");
  const data: { merchant: Awaited<ReturnType<typeof store.listMerchants>>[number]; products: Awaited<ReturnType<typeof store.listProducts>> }[] = [];
  for (const merchant of await store.listMerchants()) {
    const products = await store.listProducts(merchant.id);
    if (products.length > 0) data.push({ merchant, products });
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-extrabold">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t("subtitle")}</p>
        <ShopGrid data={data} />
      </main>
    </div>
  );
}
