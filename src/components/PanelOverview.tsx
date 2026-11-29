import { getLocale, getTranslations } from "next-intl/server";
import { PanelHeader } from "@/components/PanelHeader";
import { PanelShell, StatCard } from "@/components/PanelShell";
import { PanelSidebar } from "@/components/PanelSidebar";
import { buildSchedule } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import type { Session } from "@/server/auth";
import type { Role } from "@/server/store";

/**
 * Shared Phase 1 overview for the three role panels.
 * Figures are computed live by the real installment engine from a demo
 * purchase (clearly labelled as demo data) — no invented business metrics.
 */
export async function PanelOverview({ session, role, titleKey }: { session: Session; role: Role; titleKey: "Dashboard" | "Merchant" | "Admin" }) {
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
    <PanelShell
      title={t("title")}
      subtitle={t("subtitle")}
      sidebar={<PanelSidebar role={role} />}
      header={<PanelHeader phone={session.phone} role={session.role} />}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard index={0} label={tp("creditLimit")} value={formatMoney(demo.principal, locale)} note={tp("statNote")} />
        <StatCard
          index={1}
          label={tp("nextInstallment")}
          value={formatMoney(demo.installments[0].amount, locale)}
          note={tp("statNote")}
        />
        <StatCard index={2} label={tp("settled")} value={formatMoney(demo.downPayment, locale)} note={tp("statNote")} />
      </div>
    </PanelShell>
  );
}
