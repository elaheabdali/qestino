import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PanelLayout } from "@/components/PanelLayout";
import { requireRole } from "@/server/guard";

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await requireRole(locale, "admin");
  return (
    <PanelLayout session={session} role="admin">
      {children}
    </PanelLayout>
  );
}
