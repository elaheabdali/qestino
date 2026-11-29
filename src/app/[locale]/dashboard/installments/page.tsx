import { AlarmClock, CalendarClock, CheckCircle2, PiggyBank, XCircle } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { InstallmentsView, type HistoryRowData, type InstallmentRowData } from "@/components/InstallmentsView";
import { MoneyCountUp } from "@/components/MoneyCountUp";
import { PayoffActions } from "@/components/PayoffActions";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { getSession } from "@/server/auth";
import {
  getInstallmentsSummary,
  getPaymentHistory,
  getPayoffQuote,
  listInstallmentRows,
} from "@/server/installments-service";
import { store } from "@/server/store";

const FILTERS = ["all", "upcoming", "overdue", "paid"] as const;
type Filter = (typeof FILTERS)[number];

export default async function InstallmentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ filter?: string; payment?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("Installments");
  const { filter: rawFilter, payment } = await searchParams;
  const filter: Filter = FILTERS.includes(rawFilter as Filter) ? (rawFilter as Filter) : "all";
  const session = await getSession();
  const userId = session?.userId ?? "";
  const now = new Date();

  // Phase 8: summary, rows, history and the order list are independent
  // reads — run them concurrently instead of one after another.
  const [summary, allRows, historyRaw, userOrders] = await Promise.all([
    getInstallmentsSummary(userId, now),
    listInstallmentRows(userId, now),
    getPaymentHistory(userId),
    store.listOrdersByUser(userId),
  ]);
  const filtered = allRows.filter((row) => {
    if (filter === "all") return true;
    if (filter === "paid") return row.state === "paid";
    if (filter === "overdue") return row.state === "overdue";
    return row.state === "upcoming" || row.state === "due_soon"; // "upcoming" chip covers due-soon too
  });
  const rows: InstallmentRowData[] = filtered.map((row) => ({
    orderId: row.order.id,
    index: row.installment.index,
    ofTotal: row.order.schedule.length,
    productName: row.product ? (l === "fa" ? row.product.nameFa : row.product.nameEn) : row.order.productId,
    productIcon: row.product?.icon ?? "package",
    productSeed: row.product?.id ?? row.order.productId,
    productImageUrl: row.product?.imageUrl,
    merchantName: row.merchant ? (l === "fa" ? row.merchant.nameFa : row.merchant.nameEn) : "",
    amount: row.installment.amount,
    dueDate: row.installment.dueDate,
    state: row.state,
    penalty: row.penalty,
    daysUntilDue: row.daysUntilDue,
    paidAt: row.installment.paidAt,
    paidAmount: row.installment.paidAmount,
    penaltyPaid: row.installment.penaltyPaid,
    paidMethod: row.installment.paidMethod,
  }));
  const history: HistoryRowData[] = historyRaw.map((e) => ({
    id: e.id,
    kind: e.refType === "penalty" ? "penalty" : "installment",
    amount: e.amount,
    createdAt: e.createdAt,
  }));

  // Early-payoff quotes for the user's active orders (pure computation
  // per order — mapped, not awaited one by one).
  const payoffCandidates = userOrders
    .filter((o) => o.status === "active")
    .map((order) => ({ order, quote: getPayoffQuote(order, now) }));
  const payoffs = payoffCandidates.filter((p) => p.quote !== null);
  const payoffProductIds = [...new Set(payoffs.map((p) => p.order.productId))];
  const payoffProductList = await Promise.all(payoffProductIds.map((id) => store.getProduct(id)));
  const payoffProductsById = new Map<string, Awaited<ReturnType<typeof store.getProduct>>>();
  payoffProductIds.forEach((id, i) => payoffProductsById.set(id, payoffProductList[i]));

  const cards = [
    {
      icon: CalendarClock,
      label: t("nextDue"),
      value: summary.nextDue ? summary.nextDue.installment.amount : 0,
      sub: !summary.nextDue
        ? t("noUpcoming")
        : summary.nextDue.state === "overdue"
          ? t("nextDueOverdue", { days: Math.abs(summary.nextDue.daysUntilDue) })
          : summary.nextDue.daysUntilDue === 0
            ? t("nextDueToday")
            : t("nextDueIn", { days: summary.nextDue.daysUntilDue }),
    },
    { icon: PiggyBank, label: t("totalOutstanding"), value: summary.totalOutstanding, sub: null },
    {
      icon: AlarmClock,
      label: t("overdueAmount"),
      value: summary.overdueAmount,
      sub: summary.overduePenalty > 0 ? `${t("overduePenalty")}: ${formatMoney(summary.overduePenalty, l)}` : null,
    },
    { icon: CheckCircle2, label: t("totalPaid"), value: summary.totalPaid, sub: null },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>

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

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <section key={card.label} className="rounded-3xl border border-border bg-surface p-5">
            <p className="flex items-center gap-2 text-sm text-muted">
              <card.icon className="h-4 w-4 text-teal" />
              {card.label}
            </p>
            <p className="mt-2 text-2xl font-extrabold">
              <MoneyCountUp value={card.value} locale={l} />
            </p>
            {card.sub && <p className="mt-1 text-xs font-semibold text-accent">{card.sub}</p>}
          </section>
        ))}
      </div>

      {payoffs.length > 0 && (
        <section className="mt-6 rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-bold">{t("payoffTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("payoffDesc")}</p>
          <ul className="mt-3 space-y-3">
            {payoffs.map(({ order, quote }) => {
              const product = payoffProductsById.get(order.productId);
              return (
                <li key={order.id} className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-semibold">
                    {product ? (l === "fa" ? product.nameFa : product.nameEn) : order.productId}
                    {quote && quote.penaltyTotal > 0 && (
                      <span className="ms-2 text-xs text-accent">
                        {t("penalty")}: {formatMoney(quote.penaltyTotal, l)}
                      </span>
                    )}
                  </span>
                  {quote && <PayoffActions orderId={order.id} amountLabel={formatMoney(quote.total, l)} />}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <nav className="mt-6 flex flex-wrap gap-2" aria-label={t("title")}>
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={f === "all" ? "/dashboard/installments" : `/dashboard/installments?filter=${f}`}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
              filter === f ? "bg-teal text-teal-foreground" : "bg-surface-muted text-muted hover:opacity-80"
            }`}
          >
            {t(`filter.${f}`)}
          </Link>
        ))}
      </nav>

      <div className="mt-4">
        {allRows.length === 0 ? (
          <div className="rounded-3xl border border-border bg-surface p-6 text-center">
            <CalendarClock className="mx-auto h-8 w-8 text-muted" />
            <p className="mt-2 text-sm text-muted">{t("empty")}</p>
            <Link
              href="/shop"
              className="mt-4 inline-block rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-teal-foreground transition hover:opacity-90"
            >
              {t("emptyCta")}
            </Link>
          </div>
        ) : (
          <InstallmentsView rows={rows} history={history} locale={l} filteredEmptyLabel={t("filteredEmpty")} />
        )}
      </div>
    </div>
  );
}
