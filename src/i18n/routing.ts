import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["fa", "en"],
  defaultLocale: "fa",
});

export type AppLocale = (typeof routing.locales)[number];

export const roleHome: Record<string, string> = {
  customer: "/dashboard",
  merchant: "/merchant",
  admin: "/admin",
};
