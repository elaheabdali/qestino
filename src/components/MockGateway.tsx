"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

/**
 * The simulated gateway's two explicit choices. Each records the
 * outcome with the mock provider first, then redirects to the SAME
 * callback URL a real gateway would return to — so success, failure
 * and replay all exercise the production callback code path.
 */
export function MockGateway({ authority }: { authority: string }) {
  const t = useTranslations("Pay");
  const [busy, setBusy] = useState<"success" | "fail" | null>(null);

  async function choose(outcome: "success" | "fail") {
    setBusy(outcome);
    try {
      await fetch("/api/payments/mock-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authority, outcome }),
      });
    } finally {
      const status = outcome === "success" ? "OK" : "NOK";
      // Full navigation on purpose: the callback is an API route that
      // verifies the payment and answers with a redirect — exactly how
      // a real gateway returns the payer to the shop.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/api/payments/callback?Authority=${encodeURIComponent(authority)}&Status=${status}`;
    }
  }

  return (
    <div className="mt-6 grid gap-3 sm:grid-cols-2">
      <button
        type="button"
        onClick={() => choose("success")}
        disabled={busy !== null}
        className="flex items-center justify-center gap-2 rounded-xl bg-teal px-4 py-3 font-bold text-teal-foreground transition hover:opacity-90 disabled:opacity-50"
      >
        {busy === "success" ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
        {t("paySuccess")}
      </button>
      <button
        type="button"
        onClick={() => choose("fail")}
        disabled={busy !== null}
        className="flex items-center justify-center gap-2 rounded-xl bg-surface-muted px-4 py-3 font-bold transition hover:opacity-80 disabled:opacity-50"
      >
        {busy === "fail" ? <Loader2 className="h-5 w-5 animate-spin" /> : <XCircle className="h-5 w-5" />}
        {t("payFail")}
      </button>
    </div>
  );
}
