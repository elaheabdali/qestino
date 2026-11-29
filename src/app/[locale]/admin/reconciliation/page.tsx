import { getTranslations, setRequestLocale } from "next-intl/server";
import { ReconciliationView } from "@/components/ReconciliationView";
import { runReconciliation } from "@/server/reconciliation";

/** Admin reconciliation: the invariant checker, run on demand. */
export default async function AdminReconciliationPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("AdminOps");
  const report = await runReconciliation();

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("reconTitle")}</h1>
      <p className="mt-1 text-sm text-muted">{t("reconSubtitle")}</p>
      <div className="mt-6">
        <ReconciliationView initialReport={report} />
      </div>
    </div>
  );
}
