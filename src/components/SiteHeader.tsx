import { WalletCards } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { ThemeToggle } from "./ThemeToggle";

export function Logo({ panel = false }: { panel?: boolean }) {
  const t = useTranslations("Common");
  return (
    <Link href="/" className="group flex items-center gap-2">
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-xl text-teal-foreground ${
          panel ? "shadow-md ring-1 ring-border" : "bg-teal"
        }`}
        style={panel ? { backgroundImage: "linear-gradient(135deg, var(--teal), var(--primary))" } : undefined}
      >
        <WalletCards className="icon-pop h-5 w-5" />
      </span>
      <span className="text-lg font-bold text-foreground">{t("appName")}</span>
    </Link>
  );
}

export function SiteHeader() {
  const t = useTranslations("Common");
  const tt = useTranslations("Theme");
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Logo />
        <div className="flex items-center gap-2">
          <LocaleSwitcher />
          <ThemeToggle label={`${tt("light")} / ${tt("dark")}`} />
          <Link
            href="/login"
            className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground transition hover:opacity-90"
          >
            {t("login")}
          </Link>
        </div>
      </div>
    </header>
  );
}
