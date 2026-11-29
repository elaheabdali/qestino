import { getLocale, getTranslations } from "next-intl/server";
import { StatCard } from "@/components/PanelShell";
import { buildSchedule } from "@/lib/installments";
import { formatMoney } from "@/lib/money";

/**
 * Phase 1 overview content for the three role panels.
 * Figures are computed live by the real installment engine from a demo
 * purchase (clearly labelled as demo data) — no invented business metrics.
 * Rendered by the panel home pages inside PanelLayout.
 */
export async function PanelOverview({ titleKey }: { titleKey: "Dashboard" | "Merchant" | "Admin" }) {
  const t = await getTranslations(titleKey);
  const tp = await getTranslations("Panel");
  const locale = (await getLocale()) as "fa" | "en";

  const demo = buildSchedule({
    principal: 24_000_000,
    downPaymentPercent: 25,
    months: 6,
    startDate: new Date(Date.UTC(2025, 9, 1)),
  });

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard index={0} label={tp("creditLimit")} value={formatMoney(demo.principal, locale)} note={tp("statNote")} />
        <StatCard
          index={1}
          label={tp("nextInstallment")}
          value={formatMoney(demo.installments[0].amount, locale)}
          note={tp("statNote")}
        />
        <StatCard index={2} label={tp("settled")} value={formatMoney(demo.downPayment, locale)} note={tp("statNote")} />
      </div>
    </div>
  );
}
