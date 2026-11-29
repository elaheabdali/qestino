import type { OrderRowData } from "@/components/OrderRows";
import { orderFinancedTotal, type Order } from "@/lib/orders";
import { findOrderEntry, refundBreakdown } from "@/lib/settlements";
import { store } from "@/server/store";

/** Build the serializable DataTable row for one order (server side). */
export async function toOrderRow(order: Order, locale: "fa" | "en"): Promise<OrderRowData> {
  const entries = await store.listLedgerEntries();
  const share = findOrderEntry(entries, order.id, "merchant");
  const product = await store.getProduct(order.productId);
  const merchant = await store.getMerchant(order.merchantId);
  const customer = await store.findUserById(order.userId);
  return {
    id: order.id,
    createdAt: order.createdAt,
    customerPhone: customer?.phone ?? order.userId,
    merchantId: order.merchantId,
    merchantName: locale === "fa" ? (merchant?.nameFa ?? order.merchantId) : (merchant?.nameEn ?? order.merchantId),
    productName: locale === "fa" ? (product?.nameFa ?? order.productId) : (product?.nameEn ?? order.productId),
    totalPrice: order.totalPrice,
    downPayment: order.downPayment,
    financedTotal: orderFinancedTotal(order),
    status: order.status,
    merchantShare: share?.amount ?? 0,
    merchantShareState: !share ? "none" : share.status === "settled" ? "settled" : share.status === "refunded" ? "refunded" : "pending",
    refund: order.status === "active" ? refundBreakdown(order, entries) : undefined,
  };
}

export async function listOrderRows(locale: "fa" | "en", merchantId?: string): Promise<OrderRowData[]> {
  const orders = (await store.listOrders()).filter((o) => !merchantId || o.merchantId === merchantId);
  return Promise.all(orders.map((o) => toOrderRow(o, locale)));
}
