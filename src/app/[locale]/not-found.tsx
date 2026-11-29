import { Compass } from "lucide-react";
import { useTranslations } from "next-intl";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/navigation";

/**
 * Branded 404 for any unmatched path inside a locale (Phase 9) —
 * replaces the framework default with the product's own voice,
 * in the visitor's language.
 */
export default function LocaleNotFound() {
  const t = useTranslations("NotFound");
  return (
    <>
      <SiteHeader />
      <main className="flex justify-center px-4 py-20">
        <div className="max-w-md text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-surface-muted">
            <Compass className="h-8 w-8 text-teal" aria-hidden />
          </span>
          <p className="mt-6 text-5xl font-black text-muted" aria-hidden>
            404
          </p>
          <h1 className="mt-3 text-2xl font-extrabold">{t("title")}</h1>
          <p className="mt-3 leading-7 text-muted">{t("body")}</p>
          <Link
            href="/"
            className="mt-7 inline-block rounded-full bg-teal px-6 py-3 font-semibold text-teal-foreground transition hover:opacity-90"
          >
            {t("home")}
          </Link>
        </div>
      </main>
    </>
  );
}
