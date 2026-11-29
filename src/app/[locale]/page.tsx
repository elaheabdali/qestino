import { CheckCircle2, ShieldCheck, Store, User } from "lucide-react";
import { useTranslations } from "next-intl";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProductImage } from "@/components/ProductImage";
import { Reveal } from "@/components/Reveal";
import { ShopSkeleton } from "@/components/Skeleton";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { store } from "@/server/store";
import LandingPage from "./Landing";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <SiteHeader />
      <main>
        <LandingPage />
        <Suspense
          fallback={
            <section className="mx-auto max-w-6xl px-4 pb-14">
              <ShopSkeleton sectionsOnly />
            </section>
          }
        >
          <ShowcaseSection />
        </Suspense>
        <PanelsSection />
      </main>
      <Footer />
    </>
  );
}

/**
 * Products showcase (Phase 8): real seeded products with their photos,
 * linking into the shop — the landing no longer ends at the calculator.
 */
async function ShowcaseSection() {
  const t = await getTranslations("Showcase");
  const ts = await getTranslations("Shop");
  const locale = (await getLocale()) as "fa" | "en";
  const merchantList = await store.listMerchants();
  const perMerchant = await Promise.all(
    merchantList.map(async (merchant) => ({ merchant, products: await store.listProducts(merchant.id) })),
  );
  const items = perMerchant.flatMap(({ merchant, products }) => products.map((product) => ({ merchant, product }))).slice(0, 8);
  if (items.length === 0) return null;

  return (
    <section className="mx-auto max-w-6xl px-4 pb-14">
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-extrabold">{t("title")}</h2>
            <p className="mt-2 max-w-2xl text-muted">{t("subtitle")}</p>
          </div>
          <Link href="/shop" className="text-sm font-bold text-teal transition hover:opacity-80">
            {t("viewAll")}
          </Link>
        </div>
      </Reveal>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ merchant, product }, i) => (
          <Reveal key={product.id} delay={Math.min(i * 0.05, 0.3)}>
            <Link
              href={`/shop/${product.id}`}
              className="card-lift group block rounded-3xl border border-border bg-surface p-3"
            >
              <ProductImage product={product} alt={locale === "fa" ? product.nameFa : product.nameEn} variant="card" />
              <span className="mt-3 block px-1 font-semibold">{locale === "fa" ? product.nameFa : product.nameEn}</span>
              <span className="mt-0.5 block px-1 text-xs text-muted">
                {locale === "fa" ? merchant.nameFa : merchant.nameEn}
              </span>
              <span className="mt-1 block px-1 font-bold text-teal">{formatMoney(product.price, locale)}</span>
              <span className="mt-3 block rounded-xl bg-accent px-3 py-2.5 text-center text-sm font-bold text-accent-foreground transition group-hover:opacity-90">
                {ts("buy")}
              </span>
            </Link>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

const PANEL_ROLES = [
  { key: "customer", icon: User },
  { key: "merchant", icon: Store },
  { key: "admin", icon: ShieldCheck },
] as const;

/** "Three panels" section (Phase 8): one card per role, linking to login. */
async function PanelsSection() {
  const t = await getTranslations("Showcase");
  return (
    <section className="border-t border-border bg-surface-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-14">
        <Reveal>
          <h2 className="text-2xl font-extrabold">{t("panelsTitle")}</h2>
          <p className="mt-2 max-w-2xl text-muted">{t("panelsSubtitle")}</p>
        </Reveal>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {PANEL_ROLES.map(({ key, icon: Icon }, i) => (
            <Reveal key={key} delay={Math.min(i * 0.07, 0.3)}>
              <div className="flex h-full flex-col rounded-3xl border border-border bg-surface p-5">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal text-teal-foreground">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="font-bold">{t(`roles.${key}.title`)}</h3>
                </span>
                <p className="mt-3 text-sm leading-6 text-muted">{t(`roles.${key}.desc`)}</p>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {(["f1", "f2", "f3"] as const).map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-teal" />
                      {t(`roles.${key}.${f}`)}
                    </li>
                  ))}
                </ul>
                <Link
                  href="/login"
                  className="mt-5 block rounded-xl border border-border px-3 py-2.5 text-center text-sm font-bold transition hover:border-teal hover:bg-surface-muted"
                >
                  {t(`roles.${key}.cta`)}
                </Link>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Footer() {
  const t = useTranslations("Footer");
  return (
    <footer className="border-t border-border py-6 text-center text-sm text-muted">
      <p>{t("rights")}</p>
      <nav aria-label={t("terms")} className="mt-3 flex items-center justify-center gap-5">
        <Link href="/terms" className="font-medium transition hover:text-foreground">
          {t("terms")}
        </Link>
        <Link href="/privacy" className="font-medium transition hover:text-foreground">
          {t("privacy")}
        </Link>
      </nav>
    </footer>
  );
}
