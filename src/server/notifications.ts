import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { formatMoney } from "@/lib/money";
import { store, type Notification, type NotificationKind } from "@/server/store";

/**
 * Phase 6 — notifications.
 *
 * The persisted Notification record is the SOURCE OF TRUTH: it is
 * written in the same flow that caused the event (credit decision,
 * order activation, settlement, …) through the single notify() helper
 * below, so no event site can forget the record while doing the work.
 *
 * The SSE stream is a live hint layered on top: an in-process event
 * bus emits each new record to the streams subscribed for that user.
 * If a stream is down, nothing is lost — the bell re-reads the list
 * and the unread count from the API on reconnect. That split is what
 * makes an in-process bus acceptable here; a multi-instance deployment
 * would swap the bus for Redis pub/sub without touching notify() or
 * any call site.
 */

const globalForBus = globalThis as unknown as { qestinoNotificationBus?: EventEmitter };

function bus(): EventEmitter {
  if (!globalForBus.qestinoNotificationBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0); // one listener per open SSE stream
    globalForBus.qestinoNotificationBus = emitter;
  }
  return globalForBus.qestinoNotificationBus;
}

export interface NotifyInput {
  userId: string;
  kind: NotificationKind;
  titleFa: string;
  titleEn: string;
  bodyFa: string;
  bodyEn: string;
  refId?: string;
}

/** Write the record and fan it out to live streams. The ONLY way notifications are created. */
export async function notify(input: NotifyInput): Promise<Notification> {
  const notification: Notification = {
    id: randomUUID(),
    userId: input.userId,
    kind: input.kind,
    titleFa: input.titleFa,
    titleEn: input.titleEn,
    bodyFa: input.bodyFa,
    bodyEn: input.bodyEn,
    refId: input.refId,
    createdAt: new Date().toISOString(),
  };
  await store.addNotification(notification);
  bus().emit(`user:${input.userId}`, notification);
  return notification;
}

/** Subscribe to live notifications for one user. Returns the unsubscribe function. */
export function subscribeToNotifications(userId: string, handler: (n: Notification) => void): () => void {
  const channel = `user:${userId}`;
  bus().on(channel, handler);
  return () => {
    bus().off(channel, handler);
  };
}

/* ------------------------------------------------------------------ */
/* Bilingual builders — one per event, called from the flows           */
/* ------------------------------------------------------------------ */

const fa = (amount: number) => formatMoney(amount, "fa");
const en = (amount: number) => formatMoney(amount, "en");

export async function notifyCreditDecision(userId: string, applicationId: string, approved: boolean, detail: number | string): Promise<void> {
  if (approved) {
    await notify({
      userId,
      kind: "credit_approved",
      refId: applicationId,
      titleFa: "اعتبار شما تایید شد",
      titleEn: "Your credit was approved",
      bodyFa: `سقف اعتبار ${fa(detail as number)} برای شما فعال شد.`,
      bodyEn: `A credit limit of ${en(detail as number)} is now active for you.`,
    });
  } else {
    await notify({
      userId,
      kind: "credit_rejected",
      refId: applicationId,
      titleFa: "درخواست اعتبار رد شد",
      titleEn: "Your credit application was rejected",
      bodyFa: `دلیل: ${String(detail)}`,
      bodyEn: `Reason: ${String(detail)}`,
    });
  }
}

export async function notifyOrderCreated(merchantOwnerId: string, orderId: string, productNameFa: string, productNameEn: string, totalPrice: number): Promise<void> {
  await notify({
    userId: merchantOwnerId,
    kind: "order_created",
    refId: orderId,
    titleFa: "سفارش اقساطی جدید",
    titleEn: "New BNPL order",
    bodyFa: `«${productNameFa}» به مبلغ ${fa(totalPrice)} با اعتبار قسطینو خریداری شد.`,
    bodyEn: `"${productNameEn}" was purchased with Qestino credit for ${en(totalPrice)}.`,
  });
}

export async function notifySettlementCreated(merchantOwnerId: string, settlementId: string, totalAmount: number): Promise<void> {
  await notify({
    userId: merchantOwnerId,
    kind: "settlement_created",
    refId: settlementId,
    titleFa: "تسویه جدید ثبت شد",
    titleEn: "Settlement completed",
    bodyFa: `مبلغ ${fa(totalAmount)} به موجودی قابل برداشت شما اضافه شد.`,
    bodyEn: `${en(totalAmount)} was settled into your available balance.`,
  });
}

export async function notifyPayoutDecision(merchantOwnerId: string, requestId: string, approved: boolean, amount: number, note?: string): Promise<void> {
  await notify({
    userId: merchantOwnerId,
    kind: approved ? "payout_approved" : "payout_rejected",
    refId: requestId,
    titleFa: approved ? "درخواست برداشت تایید شد" : "درخواست برداشت رد شد",
    titleEn: approved ? "Payout approved" : "Payout rejected",
    bodyFa: approved ? `برداشت ${fa(amount)} تایید و از موجودی شما کسر شد.` : `برداشت ${fa(amount)} رد شد.${note ? ` دلیل: ${note}` : ""}`,
    bodyEn: approved ? `Your payout of ${en(amount)} was approved and deducted from your balance.` : `Your payout of ${en(amount)} was rejected.${note ? ` Note: ${note}` : ""}`,
  });
}

export async function notifyRefundToCustomer(userId: string, orderId: string, walletCredit: number): Promise<void> {
  await notify({
    userId,
    kind: "refund_executed",
    refId: orderId,
    titleFa: "بازگشت وجه سفارش",
    titleEn: "Order refunded",
    bodyFa: `مبلغ ${fa(walletCredit)} به کیف پول شما برگشت داده شد.`,
    bodyEn: `${en(walletCredit)} was refunded to your wallet.`,
  });
}

export async function notifyRefundToMerchant(merchantOwnerId: string, orderId: string): Promise<void> {
  await notify({
    userId: merchantOwnerId,
    kind: "refund_executed",
    refId: orderId,
    titleFa: "یک سفارش بازپرداخت شد",
    titleEn: "An order was refunded",
    bodyFa: "سهم شما از این سفارش طبق قوانین بازپرداخت برگشت داده شد.",
    bodyEn: "Your share of this order was reversed under the refund rules.",
  });
}

export async function notifySubscriptionRenewed(merchantOwnerId: string, merchantId: string, planNameFa: string, planNameEn: string, price: number, periodEndFa: string, periodEndEn: string): Promise<void> {
  await notify({
    userId: merchantOwnerId,
    kind: "subscription_renewed",
    refId: merchantId,
    titleFa: "اشتراک تمدید شد",
    titleEn: "Subscription renewed",
    bodyFa: `اشتراک «${planNameFa}» به مبلغ ${fa(price)} به‌صورت خودکار تمدید شد و تا ${periodEndFa} معتبر است.`,
    bodyEn: `Your "${planNameEn}" subscription was auto-renewed for ${en(price)} and is valid until ${periodEndEn}.`,
  });
}

export async function notifySubscriptionExpired(merchantOwnerId: string, merchantId: string, planNameFa: string, planNameEn: string): Promise<void> {
  await notify({
    userId: merchantOwnerId,
    kind: "subscription_expired",
    refId: merchantId,
    titleFa: "اشتراک منقضی شد",
    titleEn: "Subscription expired",
    bodyFa: `اشتراک «${planNameFa}» منقضی شده است؛ تا تمدید اشتراک، فروش اقساطی فروشگاه متوقف است.`,
    bodyEn: `Your "${planNameEn}" subscription has expired; BNPL checkout is paused until you renew.`,
  });
}
