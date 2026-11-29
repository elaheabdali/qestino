"use client";

import { Globe } from "lucide-react";
import { useLocale } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";

export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const next = locale === "fa" ? "en" : "fa";
  return (
    <button
      type="button"
      aria-label={next === "fa" ? "فارسی" : "English"}
      onClick={() => router.replace(pathname, { locale: next })}
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-sm font-medium text-foreground transition hover:bg-surface-muted"
    >
      <Globe className="h-4 w-4" />
      {next === "fa" ? "فارسی" : "EN"}
    </button>
  );
}
