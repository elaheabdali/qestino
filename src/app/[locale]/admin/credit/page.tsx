import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AdminCreditList } from "@/components/AdminCreditList";

export default async function AdminCreditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("AdminCredit");
  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      <div className="mt-6">
        <Suspense>
          <AdminCreditList />
        </Suspense>
      </div>
    </div>
  );
}
