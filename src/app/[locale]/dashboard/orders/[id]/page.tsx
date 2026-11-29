import { BadgeCheck, CheckCircle2, XCircle } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { InstallmentPayActions } from "@/components/InstallmentPayActions";
import { OrderActions } from "@/components/OrderActions";
import { PayoffActions } from "@/components/PayoffActions";
import { ProductImage } from "@/components/ProductImage";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { deriveInstallmentState, installmentPenalty, orderFinancedTotal } from "@/lib/orders";
import { getSession } from "@/server/auth";
import { getPayoffQuote } from "@/server/installments-service";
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
  const ti = await getTranslations("Installments");
  const { payment } = await searchParams;
  const session = await getSession();
  const order = await store.getOrder(id);
  if (!order || !session || order.userId !== session.userId) notFound();
  // Phase 8: product and merchant are independent reads — fetch together.
  const [product, merchant] = await Promise.all([
    store.getProduct(order.productId),
    store.getMerchant(order.merchantId),
  ]);
  const needsPayment = order.status === "payment_pending" || order.status === "payment_failed";
  const now = new Date();
  const payoffQuote = getPayoffQuote(order, now);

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
          {product && (
            <div className="group">
              <ProductImage product={product} alt={l === "fa" ? product.nameFa : product.nameEn} variant="large" />
            </div>
          )}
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

          {order.status === "completed" && (
            <p className="flex items-center gap-2 rounded-3xl border border-border bg-surface p-5 text-sm font-semibold">
              <BadgeCheck className="h-5 w-5 shrink-0 text-teal" />
              {t("completedNote")}
            </p>
          )}

          {payoffQuote && (
            <section className="rounded-3xl border border-border bg-surface p-5">
              <h2 className="font-bold">{t("payoffBannerTitle")}</h2>
              <p className="mt-1 text-sm text-muted">{t("payoffBannerDesc")}</p>
              {payoffQuote.penaltyTotal > 0 && (
                <p className="mt-2 text-sm font-semibold text-accent">
                  {ti("penalty")}: {formatMoney(payoffQuote.penaltyTotal, l)}
                </p>
              )}
              <div className="mt-3">
                <PayoffActions orderId={order.id} amountLabel={formatMoney(payoffQuote.total, l)} />
              </div>
            </section>
          )}
        </div>

        <section className="h-fit rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-bold">{t("scheduleTitle")}</h2>
          <ul className="mt-3 divide-y divide-border">
            {order.schedule.map((inst) => {
              const state = deriveInstallmentState(inst, now);
              const penalty = installmentPenalty(inst, now);
              return (
                <li key={inst.index} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">
                      {t("installment", { index: inst.index })} · {t("dueDate")}: {formatDueDate(new Date(inst.dueDate), l)}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-semibold">
                        {formatMoney(inst.status === "paid" ? (inst.paidAmount ?? inst.amount) : inst.amount, l)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          state === "paid"
                            ? "bg-teal text-teal-foreground"
                            : state === "overdue" || state === "due_soon"
                              ? "bg-accent text-accent-foreground"
                              : "bg-surface-muted text-muted"
                        }`}
                      >
                        {ti(`state.${state}`)}
                      </span>
                    </span>
                  </div>
                  {inst.status === "paid" ? (
                    <p className="mt-1 text-xs text-muted">
                      {t("paidOn")}: {inst.paidAt ? formatDueDate(new Date(inst.paidAt), l) : "—"}
                      {inst.paidMethod ? ` · ${t(`method.${inst.paidMethod}`)}` : ""}
                      {(inst.penaltyPaid ?? 0) > 0 &&
                        ` · ${t("penaltyPaidLabel")}: ${formatMoney(inst.penaltyPaid ?? 0, l)}`}
                    </p>
                  ) : (
                    order.status === "active" && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        {penalty > 0 ? (
                          <span className="text-xs font-semibold text-accent">
                            {ti("penalty")}: {formatMoney(penalty, l)} → {ti("totalDue")}:{" "}
                            {formatMoney(inst.amount + penalty, l)}
                          </span>
                        ) : (
                          <span />
                        )}
                        <InstallmentPayActions orderId={order.id} index={inst.index} />
                      </div>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
