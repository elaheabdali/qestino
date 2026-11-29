import { ArrowRight, ClipboardList } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PanelOverview } from "@/components/PanelOverview";
import { Link } from "@/i18n/navigation";

export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("AdminCredit");
  return (
    <div>
      <PanelOverview titleKey="Admin" />
      <Link
        href="/admin/credit"
        className="card-lift mt-6 flex items-center justify-between gap-3 rounded-3xl border border-border bg-surface p-5 transition hover:border-teal"
      >
        <span className="flex items-center gap-3">
          <ClipboardList className="icon-pop h-6 w-6 text-teal" />
          <span>
            <span className="block font-bold">{t("title")}</span>
            <span className="mt-0.5 block text-sm text-muted">{t("subtitle")}</span>
          </span>
        </span>
        <ArrowRight className="h-5 w-5 shrink-0 text-muted rtl:rotate-180" />
      </Link>
    </div>
  );
}
