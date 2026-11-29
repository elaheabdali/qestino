import { ArrowRight, ClipboardList } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { CheckoutClient } from "@/components/CheckoutClient";
import { ProductTile } from "@/components/ProductTile";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { getSession } from "@/server/auth";
import { getCreditView, getWalletBalance } from "@/server/payments/service";
import { store } from "@/server/store";

export default async function CheckoutPage({ params }: { params: Promise<{ locale: string; productId: string }> }) {
  const { locale, productId } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("Checkout");
  const product = await store.getProduct(productId);
  if (!product || !product.active) notFound();
  const merchant = await store.getMerchant(product.merchantId);

  const session = await getSession();
  const isCustomer = session?.role === "customer";
  const application = isCustomer ? await store.getCreditApplicationByUser(session.userId) : undefined;
  const hasCredit = Boolean(isCustomer && application?.status === "approved" && (await store.findUserById(session.userId))?.creditLimit);
  const credit = isCustomer ? await getCreditView(session.userId) : { creditLimit: 0, used: 0, available: 0 };
  const walletBalance = isCustomer ? await getWalletBalance(session.userId) : 0;

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-10">
        <Link href="/shop" className="flex items-center gap-1.5 text-sm font-semibold text-muted transition hover:text-foreground">
          <ArrowRight className="h-4 w-4 rotate-180 rtl:rotate-0" />
          {t("backToShop")}
        </Link>

        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <ProductTile icon={product.icon} seed={product.id} large />
            <h1 className="mt-4 text-2xl font-extrabold">{l === "fa" ? product.nameFa : product.nameEn}</h1>
            <p className="mt-1 text-sm text-muted">{merchant ? (l === "fa" ? merchant.nameFa : merchant.nameEn) : ""}</p>
            <p className="mt-2 text-xl font-bold text-teal">{formatMoney(product.price, l)}</p>
          </div>

          <div>
            <h2 className="mb-4 text-xl font-bold">{t("title")}</h2>
            {!session ? (
              <div className="rounded-3xl border border-border bg-surface p-6">
                <h3 className="font-bold">{t("noCreditTitle")}</h3>
                <p className="mt-1.5 text-sm text-muted">{t("noCreditDesc")}</p>
                <Link
                  href="/login"
                  className="mt-4 inline-block rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-teal-foreground transition hover:opacity-90"
                >
                  {t("noCreditCta")}
                </Link>
              </div>
            ) : !hasCredit ? (
              <div className="rounded-3xl border border-border bg-surface p-6">
                <span className="flex items-center gap-2">
                  <ClipboardList className="h-5 w-5 text-teal" />
                  <h3 className="font-bold">{t("noCreditTitle")}</h3>
                </span>
                <p className="mt-1.5 text-sm text-muted">{t("noCreditDesc")}</p>
                <Link
                  href="/dashboard/credit"
                  className="mt-4 inline-block rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-teal-foreground transition hover:opacity-90"
                >
                  {t("noCreditCta")}
                </Link>
              </div>
            ) : (
              <CheckoutClient
                productId={product.id}
                price={product.price}
                creditLimit={credit.creditLimit}
                usedCredit={credit.used}
                availableCredit={credit.available}
                walletBalance={walletBalance}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
