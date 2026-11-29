import { ShieldAlert } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";

interface LegalSection {
  heading: string;
  body: string;
}

/**
 * Shared renderer for the Terms and Privacy pages (Phase 9): title,
 * update date, intro, the honest demo-environment notice, then the
 * numbered sections. All copy lives in the Legal message namespace —
 * nothing is hardcoded here, in either language.
 */
export async function LegalPage({
  params,
  doc,
}: {
  params: Promise<{ locale: string }>;
  doc: "terms" | "privacy";
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Legal");
  const sections = t.raw(`${doc}.sections`) as LegalSection[];

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-3xl font-black">{t(`${doc}.title`)}</h1>
        <p className="mt-2 text-sm text-muted">{t(`${doc}.updated`)}</p>
        <p className="mt-5 leading-8 text-muted">{t(`${doc}.intro`)}</p>

        <div className="mt-8 flex gap-3 rounded-3xl border border-accent/50 bg-accent/10 p-5">
          <ShieldAlert className="mt-1 h-6 w-6 shrink-0 text-accent" aria-hidden />
          <div>
            <h2 className="font-bold">{t("demoNoticeTitle")}</h2>
            <p className="mt-1 text-sm leading-7 text-muted">{t("demoNoticeBody")}</p>
          </div>
        </div>

        <div className="mt-10 space-y-8">
          {sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-lg font-bold">{section.heading}</h2>
              <p className="mt-2 leading-8 text-muted">{section.body}</p>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
