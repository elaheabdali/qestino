import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PanelOverview } from "@/components/PanelOverview";
import { requireRole } from "@/server/guard";

export default async function CustomerLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await requireRole(locale, "customer");
  // Phase 1: the panel is a single overview shell; child routes slot in later phases.
  void children;
  return <PanelOverview session={session} role="customer" titleKey="Dashboard" />;
}
