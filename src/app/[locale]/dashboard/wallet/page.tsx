import { ArrowDownCircle, ArrowUpCircle, CheckCircle2, XCircle } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { MoneyCountUp } from "@/components/MoneyCountUp";
import { WalletClient } from "@/components/WalletClient";
import { formatDueDate } from "@/lib/installments";
import { walletAccount } from "@/lib/ledger";
import { formatMoney } from "@/lib/money";
import { getSession } from "@/server/auth";
import { getWalletBalance } from "@/server/payments/service";
import { store } from "@/server/store";

export default async function WalletPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ payment?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("Wallet");
  const { payment } = await searchParams;
  const session = await getSession();
  const userId = session?.userId ?? "";
  const balance = await getWalletBalance(userId);
  const entries = await store.listLedgerEntries(walletAccount(userId));

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>

      {payment === "success" && (
        <p className="mt-4 flex items-center gap-2 rounded-2xl border border-border bg-surface p-4 text-sm font-semibold">
          <CheckCircle2 className="h-5 w-5 text-teal" />
          {t("paymentSuccess")}
        </p>
      )}
      {payment === "failed" && (
        <p className="mt-4 flex items-center gap-2 rounded-2xl border border-border bg-surface p-4 text-sm font-semibold">
          <XCircle className="h-5 w-5 text-accent" />
          {t("paymentFailed")}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          <section className="rounded-3xl bg-primary p-6 text-primary-foreground">
            <p className="text-sm opacity-80">{t("balance")}</p>
            <p className="mt-2 text-3xl font-extrabold">
              <MoneyCountUp value={balance} locale={l} />
            </p>
          </section>
          <WalletClient locale={l} />
        </div>

        <section className="h-fit rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-bold">{t("transactions")}</h2>
          {entries.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t("empty")}</p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span className="flex items-center gap-2.5">
                    {entry.direction === "credit" ? (
                      <ArrowDownCircle className="h-5 w-5 shrink-0 text-teal" />
                    ) : (
                      <ArrowUpCircle className="h-5 w-5 shrink-0 text-accent" />
                    )}
                    <span>
                      <span className="block font-semibold">{t(`refType.${entry.refType}`)}</span>
                      <span className="block text-xs text-muted">
                        {formatDueDate(new Date(entry.createdAt), l)} · {t(`status.${entry.status}`)}
                      </span>
                    </span>
                  </span>
                  <span className="font-bold">
                    {entry.direction === "credit" ? "+" : "−"} {formatMoney(entry.amount, l)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
