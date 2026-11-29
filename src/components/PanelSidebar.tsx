import { Building2, LayoutDashboard, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Logo } from "./SiteHeader";
import type { Role } from "@/server/store";

const NAV: Record<Role, { icon: typeof LayoutDashboard; key: string }[]> = {
  customer: [{ icon: LayoutDashboard, key: "Dashboard" }],
  merchant: [{ icon: Building2, key: "Merchant" }],
  admin: [{ icon: ShieldCheck, key: "Admin" }],
};

export function PanelSidebar({ role }: { role: Role }) {
  const t = useTranslations();
  return (
    <div>
      <Logo />
      <nav className="mt-6 space-y-1">
        {NAV[role].map((item) => (
          <span
            key={item.key}
            className="flex items-center gap-2 rounded-xl bg-surface-muted px-3 py-2.5 text-sm font-semibold text-foreground"
          >
            <item.icon className="h-4 w-4 text-teal" />
            {t(`${item.key}.overview`)}
          </span>
        ))}
      </nav>
    </div>
  );
}
