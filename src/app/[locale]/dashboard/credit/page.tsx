import { getTranslations, setRequestLocale } from "next-intl/server";
import { CreditWizard } from "@/components/CreditWizard";

export default async function CreditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Credit");
  return (
    <div>
      <h1 className="text-2xl font-bold">{t("pageTitle")}</h1>
      <p className="mt-1 text-sm text-muted">{t("pageSubtitle")}</p>
      <div className="mt-6">
        <CreditWizard />
      </div>
    </div>
  );
}
