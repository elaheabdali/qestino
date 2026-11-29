"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useRouter } from "@/i18n/navigation";

const phoneSchema = z.object({
  phone: z.string().regex(/^09\d{9}$/, "phone"),
});
const codeSchema = z.object({
  code: z.string().regex(/^\d{5}$/, "code"),
});

type PhoneValues = z.infer<typeof phoneSchema>;
type CodeValues = z.infer<typeof codeSchema>;

export function LoginForm() {
  const t = useTranslations("Login");
  const locale = useLocale();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [demoCode, setDemoCode] = useState<string | undefined>();
  const [serverError, setServerError] = useState(false);

  const phoneForm = useForm<PhoneValues>({ resolver: zodResolver(phoneSchema) });
  const codeForm = useForm<CodeValues>({ resolver: zodResolver(codeSchema) });

  async function onPhone(values: PhoneValues) {
    setServerError(false);
    const res = await fetch("/api/auth/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      setServerError(true);
      return;
    }
    const data = (await res.json()) as { demoCode?: string };
    setPhone(values.phone);
    setDemoCode(data.demoCode);
    setStep("code");
  }

  async function onCode(values: CodeValues) {
    setServerError(false);
    const res = await fetch("/api/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code: values.code }),
    });
    if (!res.ok) {
      setServerError(true);
      return;
    }
    const data = (await res.json()) as { redirectTo: string };
    router.push(data.redirectTo, { locale: locale as "fa" | "en" });
    router.refresh();
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-foreground outline-none focus:ring-2 focus:ring-ring";
  const buttonClass =
    "mt-4 w-full rounded-xl bg-teal px-4 py-2.5 font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-60";

  return (
    <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-6 shadow-sm">
      <h1 className="text-xl font-bold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>

      <AnimatePresence mode="wait" initial={false}>
        {step === "phone" ? (
          <motion.form
            key="phone"
            initial={reduceMotion ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, x: -24 }}
            transition={{ duration: 0.25 }}
            onSubmit={phoneForm.handleSubmit(onPhone)}
          >
            <label className="mt-5 block text-sm font-medium" htmlFor="phone">
              {t("phone")}
            </label>
            <input id="phone" dir="ltr" inputMode="tel" className={inputClass} {...phoneForm.register("phone")} />
            {phoneForm.formState.errors.phone && (
              <p className="mt-1 text-sm text-red-600 dark:text-red-400">{t("phoneInvalid")}</p>
            )}
            <button type="submit" className={buttonClass} disabled={phoneForm.formState.isSubmitting}>
              {t("requestCode")}
            </button>
          </motion.form>
        ) : (
          <motion.form
            key="code"
            initial={reduceMotion ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, x: -24 }}
            transition={{ duration: 0.25 }}
            onSubmit={codeForm.handleSubmit(onCode)}
          >
            <label className="mt-5 block text-sm font-medium" htmlFor="code">
              {t("code")}
            </label>
            <input id="code" dir="ltr" inputMode="numeric" className={inputClass} {...codeForm.register("code")} />
            {codeForm.formState.errors.code && (
              <p className="mt-1 text-sm text-red-600 dark:text-red-400">{t("codeRequired")}</p>
            )}
            {demoCode && (
              <p className="mt-3 rounded-xl bg-accent/15 px-3 py-2 text-sm font-semibold text-foreground">
                {t("demoCode", { code: demoCode })}
              </p>
            )}
            <button type="submit" className={buttonClass} disabled={codeForm.formState.isSubmitting}>
              {t("verify")}
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {serverError && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{t("error")}</p>}
      <p className="mt-5 text-xs leading-6 text-muted">{t("demoAccounts")}</p>
    </div>
  );
}
