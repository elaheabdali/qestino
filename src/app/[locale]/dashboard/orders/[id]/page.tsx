import { CheckCircle2, XCircle } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { OrderActions } from "@/components/OrderActions";
import { ProductTile } from "@/components/ProductTile";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { orderFinancedTotal } from "@/lib/orders";
import { getSession } from "@/server/auth";
import { store } from "@/server/store";

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ payment?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("Orders");
  const { payment } = await searchParams;
  const session = await getSession();
  const order = store.getOrder(id);
  if (!order || !session || order.userId !== session.userId) notFound();
  const product = store.getProduct(order.productId);
  const merchant = store.getMerchant(order.merchantId);
  const needsPayment = order.status === "payment_pending" || order.status === "payment_failed";

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{product ? (l === "fa" ? product.nameFa : product.nameEn) : order.productId}</h1>
          <p className="mt-1 text-sm text-muted">
            {merchant ? (l === "fa" ? merchant.nameFa : merchant.nameEn) : ""} · {t("orderDate")}:{" "}
            {formatDueDate(new Date(order.createdAt), l)}
          </p>
        </div>
        <span className="rounded-full bg-surface-muted px-3 py-1.5 text-sm font-bold">{t(`status.${order.status}`)}</span>
      </div>

      {payment === "success" && (
        <p className="mt-4 flex items-center gap-2 rounded-2xl border border-border bg-surface p-4 text-sm font-semibold">
          <CheckCircle2 className="h-5 w-5 text-teal" />
          {t("paymentSuccess")}
        </p>
      )}
      {(payment === "failed" || order.status === "payment_failed") && needsPayment && (
        <p className="mt-4 flex items-center gap-2 rounded-2xl border border-border bg-surface p-4 text-sm font-semibold">
          <XCircle className="h-5 w-5 text-accent" />
          {t("paymentFailed")}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          {product && <ProductTile icon={product.icon} seed={product.id} large />}
          <section className="rounded-3xl border border-border bg-surface p-5">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">{t("totalPrice")}</dt>
                <dd className="font-semibold">{formatMoney(order.totalPrice, l)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t("downPayment")}</dt>
                <dd className="font-semibold">{formatMoney(order.downPayment, l)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t("financed")}</dt>
                <dd className="font-semibold">{formatMoney(orderFinancedTotal(order), l)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t("monthsLabel", { count: order.months })}</dt>
                <dd className="font-semibold">
                  {order.schedule[0] ? formatMoney(order.schedule[0].amount, l) : "—"} / {t("perInstallment")}
                </dd>
              </div>
            </dl>
            {needsPayment && <OrderActions orderId={order.id} />}
          </section>
        </div>

        <section className="h-fit rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-bold">{t("scheduleTitle")}</h2>
          <ul className="mt-3 divide-y divide-border">
            {order.schedule.map((inst) => (
              <li key={inst.index} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-muted">
                  {t("installment", { index: inst.index })} · {t("dueDate")}: {formatDueDate(new Date(inst.dueDate), l)}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold">{formatMoney(inst.amount, l)}</span>
                  <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted">
                    {t(inst.status)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
