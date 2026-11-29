import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/SiteHeader";
import LandingPage from "./Landing";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <SiteHeader />
      <main>
        <LandingPage />
      </main>
      <Footer />
    </>
  );
}

function Footer() {
  const t = useTranslations("Footer");
  return (
    <footer className="border-t border-border py-6 text-center text-sm text-muted">{t("rights")}</footer>
  );
}
