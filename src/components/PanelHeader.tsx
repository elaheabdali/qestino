"use client";

import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./ThemeToggle";

export function PanelHeader({ phone, role }: { phone: string; role: string }) {
  const t = useTranslations("Common");
  const tp = useTranslations("Panel");
  const tt = useTranslations("Theme");
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex items-center gap-2">
      <div className="hidden text-end text-xs leading-5 text-muted sm:block">
        <p dir="ltr" className="font-semibold text-foreground">{phone}</p>
        <p>
          {tp("role")}: {role}
        </p>
      </div>
      <NotificationBell />
      <LocaleSwitcher />
      <ThemeToggle label={`${tt("light")} / ${tt("dark")}`} />
      <button
        type="button"
        onClick={logout}
        aria-label={t("logout")}
        title={t("logout")}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-muted"
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}
