import { Building2, CalendarClock, ClipboardList, CreditCard, HandCoins, Layers, LayoutDashboard, Package, Scale, ScrollText, ShieldCheck, Store, Wallet } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "./SiteHeader";
import type { Role } from "@/server/store";

const NAV: Record<Role, { icon: typeof LayoutDashboard; key: string; href: string }[]> = {
  customer: [
    { icon: LayoutDashboard, key: "overview", href: "/dashboard" },
    { icon: ClipboardList, key: "credit", href: "/dashboard/credit" },
    { icon: Wallet, key: "wallet", href: "/dashboard/wallet" },
    { icon: Store, key: "shop", href: "/shop" },
    { icon: Package, key: "orders", href: "/dashboard/orders" },
    { icon: CalendarClock, key: "installments", href: "/dashboard/installments" },
  ],
  merchant: [
    { icon: Building2, key: "overview", href: "/merchant" },
    { icon: Package, key: "merchantOrders", href: "/merchant/orders" },
    { icon: HandCoins, key: "merchantSettlements", href: "/merchant/settlements" },
    { icon: CreditCard, key: "merchantSubscription", href: "/merchant/subscription" },
  ],
  admin: [
    { icon: ShieldCheck, key: "overview", href: "/admin" },
    { icon: ClipboardList, key: "creditQueue", href: "/admin/credit" },
    { icon: Package, key: "adminOrders", href: "/admin/orders" },
    { icon: HandCoins, key: "adminSettlements", href: "/admin/settlements" },
    { icon: ScrollText, key: "adminLedger", href: "/admin/ledger" },
    { icon: Scale, key: "reconciliation", href: "/admin/reconciliation" },
    { icon: Layers, key: "adminPlans", href: "/admin/plans" },
  ],
};

export function PanelSidebar({ role }: { role: Role }) {
  const t = useTranslations("Nav");
  return (
    <div>
      <Logo />
      <nav className="mt-6 space-y-1">
        {NAV[role].map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-foreground transition hover:bg-surface-muted"
          >
            <item.icon className="h-4 w-4 text-teal" />
            {t(item.key)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
