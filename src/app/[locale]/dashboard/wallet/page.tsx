import { ArrowDownCircle, ArrowUpCircle, CheckCircle2, XCircle } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { MoneyCountUp } from "@/components/MoneyCountUp";
import { Bar } from "@/components/Skeleton";
import { WalletClient } from "@/components/WalletClient";
import { formatDueDate } from "@/lib/installments";
import { walletAccount } from "@/lib/ledger";
import { formatMoney } from "@/lib/money";
import { getSession } from "@/server/auth";
import { getWalletBalance } from "@/server/payments/service";
import { store } from "@/server/store";

function BalanceFallback() {
  return (
    <div aria-hidden className="animate-pulse rounded-3xl bg-primary p-6">
      <Bar className="h-4 w-24 bg-white/30" />
      <Bar className="mt-3 h-9 w-44 bg-white/30" />
    </div>
  );
}

function TransactionsFallback() {
  return (
    <div aria-hidden className="h-fit animate-pulse rounded-3xl border border-border bg-surface p-5">
      <Bar className="h-5 w-32" />
      <div className="mt-4 space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between">
            <Bar className="h-4 w-36" />
            <Bar className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Balance card — its own fetch, streams in independently (Phase 8). */
async function BalanceSection({ userId, locale }: { userId: string; locale: "fa" | "en" }) {
  const t = await getTranslations("Wallet");
  const balance = await getWalletBalance(userId);
  return (
    <section className="rounded-3xl bg-primary p-6 text-primary-foreground">
      <p className="text-sm opacity-80">{t("balance")}</p>
      <p className="mt-2 text-3xl font-extrabold">
        <MoneyCountUp value={balance} locale={locale} />
      </p>
    </section>
  );
}

/** Transaction history — independent of the balance, streams separately. */
async function TransactionsSection({ userId, locale }: { userId: string; locale: "fa" | "en" }) {
  const t = await getTranslations("Wallet");
  const entries = await store.listLedgerEntries(walletAccount(userId));
  return (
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
                    {formatDueDate(new Date(entry.createdAt), locale)} · {t(`status.${entry.status}`)}
                  </span>
                </span>
              </span>
              <span className="font-bold">
                {entry.direction === "credit" ? "+" : "−"} {formatMoney(entry.amount, locale)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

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

      {/* Balance and history fetch independently and stream in as they
          are ready (Phase 8) instead of blocking on two sequential
          round trips before anything renders. */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          <Suspense fallback={<BalanceFallback />}>
            <BalanceSection userId={userId} locale={l} />
          </Suspense>
          <WalletClient locale={l} />
        </div>
        <Suspense fallback={<TransactionsFallback />}>
          <TransactionsSection userId={userId} locale={l} />
        </Suspense>
      </div>
    </div>
  );
}
