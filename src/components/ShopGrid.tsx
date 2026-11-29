"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { ProductImage } from "@/components/ProductImage";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import type { Merchant, Product } from "@/server/store";

/** Merchant sections with animated product cards (client for Motion). */
export function ShopGrid({ data }: { data: { merchant: Merchant; products: Product[] }[] }) {
  const t = useTranslations("Shop");
  const locale = useLocale() as "fa" | "en";

  return (
    <>
      {data.map(({ merchant, products }) => (
        <section key={merchant.id} className="mt-10">
          <div className="flex items-baseline gap-3">
            <h2 className="text-xl font-bold">{locale === "fa" ? merchant.nameFa : merchant.nameEn}</h2>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold text-muted">
              {t(`category.${merchant.category}`)}
            </span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {products.map((product, i) => (
              <motion.article
                key={product.id}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ delay: i * 0.05 }}
                className="group rounded-3xl border border-border bg-surface p-3"
              >
                <ProductImage product={product} alt={locale === "fa" ? product.nameFa : product.nameEn} variant="card" />
                <h3 className="mt-3 px-1 font-semibold">{locale === "fa" ? product.nameFa : product.nameEn}</h3>
                <p className="mt-1 px-1 font-bold text-teal">{formatMoney(product.price, locale)}</p>
                <Link
                  href={`/shop/${product.id}`}
                  className="mt-3 block rounded-xl bg-accent px-3 py-2.5 text-center text-sm font-bold text-accent-foreground transition hover:opacity-90"
                >
                  {t("buy")}
                </Link>
              </motion.article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
