import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PanelOverview } from "@/components/PanelOverview";
import { requireRole } from "@/server/guard";

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await requireRole(locale, "admin");
  void children;
  return <PanelOverview session={session} role="admin" titleKey="Admin" />;
}
