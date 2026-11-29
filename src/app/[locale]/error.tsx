"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Locale error boundary (Phase 9): a render/data error inside a
 * locale segment lands here instead of the framework's default
 * screen. The copy is localized; the retry re-renders the segment.
 */
export default function LocaleError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("ErrorPage");
  return (
    <main className="flex justify-center px-4 py-20">
      <div className="max-w-md text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-surface-muted">
          <TriangleAlert className="h-8 w-8 text-accent" aria-hidden />
        </span>
        <h1 className="mt-6 text-2xl font-extrabold">{t("title")}</h1>
        <p className="mt-3 leading-7 text-muted">{t("body")}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-7 rounded-full bg-teal px-6 py-3 font-semibold text-teal-foreground transition hover:opacity-90"
        >
          {t("retry")}
        </button>
      </div>
    </main>
  );
}
