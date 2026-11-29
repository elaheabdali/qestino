"use client";

import {
  Building2,
  CalendarClock,
  ClipboardList,
  CreditCard,
  HandCoins,
  Layers,
  LayoutDashboard,
  LogOut,
  Package,
  Scale,
  ScrollText,
  ShieldCheck,
  Store,
  Wallet,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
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

/** The active item is the longest nav href matching the current path,
 *  so /dashboard/orders/123 highlights Orders, not Overview. */
function activeHref(items: { href: string }[], pathname: string): string | undefined {
  let best: string | undefined;
  for (const item of items) {
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
      if (!best || item.href.length > best.length) best = item.href;
    }
  }
  return best;
}

export function PanelSidebar({ role, phone }: { role: Role; phone: string }) {
  const t = useTranslations("Nav");
  const tp = useTranslations("Panel");
  const tc = useTranslations("Common");
  const pathname = usePathname();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const items = NAV[role];
  const active = activeHref(items, pathname);
  const roleLabel = tp(`roles.${role}`);
  const initials = roleLabel.trim().charAt(0);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex h-full flex-col">
      <Logo panel />
      <motion.nav
        className="mt-6 space-y-1"
        initial="hidden"
        animate="show"
        variants={{ hidden: {}, show: { transition: { staggerChildren: reduceMotion ? 0 : 0.05 } } }}
        aria-label={roleLabel}
      >
        {items.map((item) => {
          const isActive = item.href === active;
          return (
            <motion.div
              key={item.key}
              variants={{
                hidden: reduceMotion ? { opacity: 0 } : { opacity: 0, x: -8 },
                show: { opacity: 1, x: 0, transition: { duration: 0.25, ease: "easeOut" } },
              }}
            >
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                  isActive ? "text-foreground" : "text-muted hover:bg-surface-muted hover:text-foreground"
                }`}
              >
                {isActive && (
                  <>
                    <motion.span
                      layoutId="sidebar-pill"
                      className="absolute inset-0 rounded-xl bg-surface-muted"
                      transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    />
                    <motion.span
                      layoutId="sidebar-bar"
                      className="absolute inset-y-2 start-0 w-1 rounded-full bg-teal"
                      transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    />
                  </>
                )}
                <item.icon className={`icon-pop relative z-10 h-4 w-4 ${isActive ? "text-teal" : ""}`} />
                <span className="relative z-10">{t(item.key)}</span>
              </Link>
            </motion.div>
          );
        })}
      </motion.nav>

      <div className="mt-auto pt-6">
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-background/60 p-3">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white"
            style={{ backgroundImage: "linear-gradient(135deg, var(--teal), var(--primary))" }}
          >
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold">{roleLabel}</span>
              <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                {role}
              </span>
            </span>
            <span dir="ltr" className="block truncate text-end text-xs text-muted">
              {phone}
            </span>
          </span>
          <button
            type="button"
            onClick={logout}
            aria-label={tc("logout")}
            title={tc("logout")}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-muted hover:text-red-600 dark:hover:text-red-400"
          >
            <LogOut className="icon-pop h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
