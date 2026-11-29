import { Package } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { orderFinancedTotal } from "@/lib/orders";
import { getSession } from "@/server/auth";
import { store } from "@/server/store";

const STATUS_STYLES: Record<string, string> = {
  active: "bg-teal text-teal-foreground",
  completed: "bg-teal text-teal-foreground",
  payment_pending: "bg-accent text-accent-foreground",
  payment_failed: "bg-accent text-accent-foreground",
  cancelled: "bg-surface-muted text-muted",
};

export default async function OrdersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("Orders");
  const session = await getSession();
  const orders = session ? await store.listOrdersByUser(session.userId) : [];
  const productsById = new Map<string, Awaited<ReturnType<typeof store.getProduct>>>();
  const merchantsById = new Map<string, Awaited<ReturnType<typeof store.getMerchant>>>();
  for (const order of orders) {
    if (!productsById.has(order.productId)) productsById.set(order.productId, await store.getProduct(order.productId));
    if (!merchantsById.has(order.merchantId)) merchantsById.set(order.merchantId, await store.getMerchant(order.merchantId));
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      {orders.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-border bg-surface p-6 text-center">
          <Package className="mx-auto h-8 w-8 text-muted" />
          <p className="mt-2 text-sm text-muted">{t("empty")}</p>
          <Link
            href="/shop"
            className="mt-4 inline-block rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-teal-foreground transition hover:opacity-90"
          >
            {t("emptyCta")}
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {orders.map((order) => {
            const product = productsById.get(order.productId);
            const merchant = merchantsById.get(order.merchantId);
            const nextUnpaid = order.schedule.find((i) => i.status === "unpaid");
            return (
              <Link
                key={order.id}
                href={`/dashboard/orders/${order.id}`}
                className="rounded-3xl border border-border bg-surface p-5 transition hover:bg-surface-muted"
              >
                <span className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block font-bold">{product ? (l === "fa" ? product.nameFa : product.nameEn) : order.productId}</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {merchant ? (l === "fa" ? merchant.nameFa : merchant.nameEn) : ""} · {formatDueDate(new Date(order.createdAt), l)}
                    </span>
                  </span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[order.status]}`}>
                    {t(`status.${order.status}`)}
                  </span>
                </span>
                <span className="mt-4 grid grid-cols-3 gap-2 text-sm">
                  <span>
                    <span className="block text-xs text-muted">{t("totalPrice")}</span>
                    <span className="font-semibold">{formatMoney(order.totalPrice, l)}</span>
                  </span>
                  <span>
                    <span className="block text-xs text-muted">{t("financed")}</span>
                    <span className="font-semibold">{formatMoney(orderFinancedTotal(order), l)}</span>
                  </span>
                  <span>
                    <span className="block text-xs text-muted">{t("perInstallment")}</span>
                    <span className="font-semibold">
                      {order.schedule[0] ? formatMoney(order.schedule[0].amount, l) : "—"}
                    </span>
                  </span>
                </span>
                <span className="mt-3 block text-xs text-muted">
                  {t("monthsLabel", { count: order.months })}
                  {nextUnpaid && order.status === "active"
                    ? ` · ${t("nextDue")}: ${formatDueDate(new Date(nextUnpaid.dueDate), l)}`
                    : ""}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
