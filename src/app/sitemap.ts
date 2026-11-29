import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { SEED_PRODUCTS } from "@/server/seed-data";

const BASE_URL = "https://qestino.vercel.app";

/**
 * Sitemap (Phase 9): the public surface only — landing, shop, every
 * seeded product page, login and the legal pages — in both locales.
 * Panels are signed-in surfaces and deliberately absent (robots.txt
 * disallows them as well).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const staticPaths = ["", "/shop", "/login", "/terms", "/privacy"];
  const productPaths = SEED_PRODUCTS.filter((p) => p.active).map((p) => `/shop/${p.id}`);
  return routing.locales.flatMap((locale) =>
    [...staticPaths, ...productPaths].map((path) => ({
      url: `${BASE_URL}/${locale}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : path.startsWith("/shop/") ? 0.7 : 0.8,
    })),
  );
}
