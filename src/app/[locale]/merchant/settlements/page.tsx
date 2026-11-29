import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { MerchantPayoutForm } from "@/components/MerchantPayoutForm";
import { formatDueDate } from "@/lib/installments";
import { formatMoney } from "@/lib/money";
import { pendingShareEntries } from "@/lib/settlements";
import { getSession } from "@/server/auth";
import { getMerchantFinance, ownMerchant } from "@/server/settlements";
import { store } from "@/server/store";

/**
 * Merchant settlements: share entries still pending settlement, the
 * settlement batches they joined, a payout request form against the
 * derived available balance, and the payout request history.
 */
export default async function MerchantSettlementsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("MerchantPanel");
  const session = await getSession();
  const merchant = session ? await ownMerchant(session.userId) : undefined;

  if (!merchant) {
    return (
      <div>
        <h1 className="text-2xl font-bold">{t("settlementsTitle")}</h1>
        <p className="mt-2 text-sm text-muted">{t("noMerchant")}</p>
      </div>
    );
  }

  // Phase 8: four independent reads, fetched concurrently.
  const [allEntries, batches, payouts, finance] = await Promise.all([
    store.listLedgerEntries(),
    store.listSettlements(merchant.id),
    store.listPayoutRequests(merchant.id),
    getMerchantFinance(merchant.id),
  ]);
  const pending = pendingShareEntries(allEntries, merchant.id);

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("settlementsTitle")}</h1>
      <p className="mt-1 text-sm text-muted">{t("settlementsSubtitle")}</p>

      <div className="mt-6">
        <MerchantPayoutForm availableBalance={finance.availableBalance} />
      </div>

      <h2 className="mt-8 text-lg font-bold">{t("pendingEntries")}</h2>
      {pending.length === 0 ? (
        <p className="mt-3 rounded-3xl border border-border bg-surface p-6 text-center text-sm text-muted">{t("pendingEmpty")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {pending.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
              <span dir="ltr" className="text-xs text-muted">
                {e.idempotencyKey}
              </span>
              <span>{formatDueDate(new Date(e.createdAt), l)}</span>
              <span className="font-bold">{formatMoney(e.amount, l)}</span>
            </div>
          ))}
        </div>
      )}

      <h2 className="mt-8 text-lg font-bold">{t("settlementHistory")}</h2>
      {batches.length === 0 ? (
        <p className="mt-3 rounded-3xl border border-border bg-surface p-6 text-center text-sm text-muted">{t("settlementHistoryEmpty")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {batches.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
              <span>{formatDueDate(new Date(b.createdAt), l)}</span>
              <span className="text-muted">{t("batchEntries", { count: b.entryIds.length })}</span>
              <span className="font-bold">{formatMoney(b.totalAmount, l)}</span>
            </div>
          ))}
        </div>
      )}

      <h2 className="mt-8 text-lg font-bold">{t("payoutHistory")}</h2>
      {payouts.length === 0 ? (
        <p className="mt-3 rounded-3xl border border-border bg-surface p-6 text-center text-sm text-muted">{t("payoutHistoryEmpty")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {payouts.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
              <span>{formatDueDate(new Date(p.createdAt), l)}</span>
              <span className="font-bold">{formatMoney(p.amount, l)}</span>
              <span className={p.status === "approved" ? "font-bold text-teal" : p.status === "rejected" ? "font-bold text-accent" : "font-bold"}>
                {t(`payoutStatus.${p.status}`)}
              </span>
              {p.note && <span className="text-muted">{p.note}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
