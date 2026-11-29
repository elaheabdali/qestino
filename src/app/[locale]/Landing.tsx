"use client";

import { Calculator as CalcIcon, Landmark, ShieldCheck, Users } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { Calculator } from "@/components/Calculator";
import { Link } from "@/i18n/navigation";

const FEATURE_ICONS = [CalcIcon, ShieldCheck, Landmark, Users] as const;
const FEATURE_KEYS = ["calc", "otp", "ledger", "roles"] as const;

export default function LandingPage() {
  const t = useTranslations("Hero");
  const tf = useTranslations("Features");
  const tc = useTranslations("Common");
  const reduceMotion = useReducedMotion();
  const fadeUp = (delay: number) => ({
    initial: reduceMotion ? (false as const) : { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: reduceMotion ? 0 : delay, duration: 0.5 },
  });

  return (
    <>
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-14 lg:grid-cols-2 lg:items-start">
        <div>
          <motion.p {...fadeUp(0)} className="text-sm font-semibold text-teal">
            {tc("tagline")}
          </motion.p>
          <motion.h1 {...fadeUp(0.08)} className="mt-3 text-4xl font-black leading-tight lg:text-5xl">
            {t("title")}
          </motion.h1>
          <motion.p {...fadeUp(0.16)} className="mt-4 leading-8 text-muted">
            {t("subtitle")}
          </motion.p>
          <motion.div {...fadeUp(0.24)} className="mt-6 flex flex-wrap gap-3">
            <a
              href="#calculator"
              className="rounded-full bg-teal px-5 py-3 font-semibold text-teal-foreground transition hover:opacity-90"
            >
              {t("cta")}
            </a>
            <Link
              href="/login"
              className="rounded-full border border-border bg-surface px-5 py-3 font-semibold text-foreground transition hover:bg-surface-muted"
            >
              {t("ctaLogin")}
            </Link>
          </motion.div>

          <div className="mt-12">
            <h2 className="text-xl font-bold">{tf("title")}</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {FEATURE_KEYS.map((key, i) => {
                const Icon = FEATURE_ICONS[i];
                return (
                  <motion.div
                    key={key}
                    {...fadeUp(0.1 + i * 0.07)}
                    className="rounded-3xl border border-border bg-surface p-4"
                  >
                    <Icon className="h-6 w-6 text-accent" />
                    <h3 className="mt-2 font-semibold">{tf(`items.${key}.title`)}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted">{tf(`items.${key}.desc`)}</p>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>

        <motion.div {...fadeUp(0.2)}>
          <Calculator />
        </motion.div>
      </section>
    </>
  );
}
