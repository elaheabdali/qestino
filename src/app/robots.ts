import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";

const BASE_URL = "https://qestino.vercel.app";

/**
 * robots.txt (Phase 9): public pages are crawlable; the API and the
 * signed-in panels (customer dashboard, merchant, admin) and the
 * gateway page are not — they are per-user surfaces, not content.
 */
export default function robots(): MetadataRoute.Robots {
  const panelPaths = routing.locales.flatMap((locale) => [
    `/${locale}/dashboard`,
    `/${locale}/merchant`,
    `/${locale}/admin`,
    `/${locale}/pay`,
  ]);
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", ...panelPaths],
      },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
