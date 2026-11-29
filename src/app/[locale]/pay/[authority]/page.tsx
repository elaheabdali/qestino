import { FlaskConical } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { MockGateway } from "@/components/MockGateway";
import { formatMoney } from "@/lib/money";
import { store } from "@/server/store";

/**
 * The simulated gateway page (mock provider). Clearly labelled as a
 * simulation: the payer explicitly picks the outcome, and the page
 * returns through the real callback route either way.
 */
export default async function MockPayPage({ params }: { params: Promise<{ locale: string; authority: string }> }) {
  const { locale, authority } = await params;
  setRequestLocale(locale);
  const l = (await getLocale()) as "fa" | "en";
  const t = await getTranslations("Pay");
  const intent = await store.getPaymentIntentByAuthority(authority);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-border bg-surface p-6">
        <span className="flex items-center gap-2 rounded-full bg-surface-muted px-3 py-1.5 text-xs font-bold text-muted w-fit">
          <FlaskConical className="h-4 w-4 text-accent" />
          {t("simulation")}
        </span>
        <h1 className="mt-4 text-2xl font-extrabold">{t("title")}</h1>
        {!intent ? (
          <p className="mt-3 text-sm text-muted">{t("notFound")}</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted">{t("desc")}</p>
            <p className="mt-4 flex items-baseline justify-between rounded-2xl bg-surface-muted p-4">
              <span className="text-sm text-muted">{t("amount")}</span>
              <span className="text-xl font-extrabold">{formatMoney(intent.amount, l)}</span>
            </p>
            <MockGateway authority={authority} />
          </>
        )}
      </div>
    </main>
  );
}
