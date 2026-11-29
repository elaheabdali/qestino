"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  Coins,
  FolderCheck,
  Loader2,
  Send,
  UserRound,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch, type Resolver } from "react-hook-form";
import { z } from "zod";
import { AiExtractPanel } from "@/components/AiExtractPanel";
import { CreditStatus } from "@/components/CreditStatus";
import { DocumentUploader, type UiDocument } from "@/components/DocumentUploader";
import {
  validateNationalCode,
  type CreditApplication,
  type DocumentKind,
  type JobType,
} from "@/lib/credit";
import { formatDueDate } from "@/lib/installments";
import { formatMoney, parseDigits } from "@/lib/money";

interface WizardValues {
  fullName: string;
  nationalId: string;
  birthDate: string;
  jobType: JobType | "";
  employer: string;
  monthlyIncome: number;
  workExperienceYears: number;
  requestedAmount: number;
}

const STEP_FIELDS: (keyof WizardValues)[][] = [
  ["fullName", "nationalId", "birthDate"],
  ["jobType", "employer", "monthlyIncome", "workExperienceYears"],
  ["requestedAmount"],
  [],
];

const STEP_ICONS = [UserRound, Briefcase, Coins, FolderCheck];
const DOC_KINDS: { kind: DocumentKind; required: boolean }[] = [
  { kind: "national_card", required: true },
  { kind: "payslip", required: true },
  { kind: "bank_statement", required: false },
];

/** Persian/Arabic digits -> Latin, preserving leading zeros (national codes!). */
function toLatinDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

function MoneyInput({
  value,
  onChange,
  locale,
  id,
  invalid,
}: {
  value: number;
  onChange: (v: number) => void;
  locale: "fa" | "en";
  id: string;
  invalid?: boolean;
}) {
  // While focused the user sees their raw typing; on blur the value is
  // shown grouped/localized. No effect needed — display is derived.
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const display = focused ? draft : value ? value.toLocaleString(locale === "fa" ? "fa-IR" : "en-US") : "";

  return (
    <input
      id={id}
      inputMode="numeric"
      dir="ltr"
      value={display}
      aria-invalid={invalid}
      onFocus={() => {
        setDraft(value ? String(value) : "");
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = parseDigits(e.target.value);
        onChange(Number.isNaN(parsed) ? 0 : parsed);
      }}
      className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-start text-foreground"
    />
  );
}

const inputClass = "mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-foreground";
const labelClass = "block text-sm font-medium text-muted";

export function CreditWizard() {
  const t = useTranslations("Credit");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [documents, setDocuments] = useState<UiDocument[]>([]);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [submitError, setSubmitError] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [finishedApp, setFinishedApp] = useState<CreditApplication | null>(null);
  const hydrated = useRef(false);

  const { data, isLoading } = useQuery({
    queryKey: ["credit-draft"],
    queryFn: async () => {
      const res = await fetch("/api/credit/draft");
      if (!res.ok) throw new Error("load_failed");
      return (await res.json()) as { application: CreditApplication };
    },
  });
  const application = data?.application;

  const schema = useMemo(
    () =>
      z.object({
        fullName: z.string().trim().min(3, t("errors.fullName")),
        nationalId: z
          .string()
          .refine((v) => validateNationalCode(v), t("errors.nationalId")),
        birthDate: z.string().trim().min(8, t("errors.birthDate")),
        jobType: z.enum(["employee", "self_employed", "retired", "other"], {
          error: t("errors.jobType"),
        }),
        employer: z.string().max(120),
        monthlyIncome: z.number().int().positive(t("errors.monthlyIncome")),
        workExperienceYears: z.number().int().min(0).max(60),
        requestedAmount: z.number().int().positive(t("errors.requestedAmount")),
      }),
    [t],
  );

  const form = useForm<WizardValues>({
    resolver: zodResolver(schema) as Resolver<WizardValues>,
    mode: "onTouched",
    defaultValues: {
      fullName: "",
      nationalId: "",
      birthDate: "",
      jobType: "",
      employer: "",
      monthlyIncome: 0,
      workExperienceYears: 0,
      requestedAmount: 0,
    },
  });
  const { register, control, trigger, reset, formState, setValue } = form;
  const values = useWatch({ control }) as WizardValues;

  // Hydrate once from the loaded draft.
  useEffect(() => {
    if (!application || hydrated.current) return;
    hydrated.current = true;
    reset({
      fullName: application.fullName,
      nationalId: application.nationalId,
      birthDate: application.birthDate,
      jobType: application.jobType,
      employer: application.employer,
      monthlyIncome: application.monthlyIncome,
      workExperienceYears: application.workExperienceYears,
      requestedAmount: application.requestedAmount,
    });
    setStep(Math.min(application.currentStep, 3));
    setDocuments(application.documents);
  }, [application, reset]);

  // Debounced draft auto-save (fields + current step, never documents).
  useEffect(() => {
    if (!hydrated.current || !application || application.status !== "draft") return;
    setSaveState("saving");
    const timer = setTimeout(async () => {
      const res = await fetch("/api/credit/draft", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, currentStep: step }),
      }).catch(() => null);
      setSaveState(res?.ok ? "saved" : "idle");
    }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.fullName, values.nationalId, values.birthDate, values.jobType, values.employer, values.monthlyIncome, values.workExperienceYears, values.requestedAmount, step]);

  if (isLoading || !application) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("loading")}
      </p>
    );
  }

  const shownApp = finishedApp ?? application;
  if (shownApp.status !== "draft") {
    return <CreditStatus application={shownApp} />;
  }

  async function next() {
    const fields = STEP_FIELDS[step];
    if (fields.length > 0 && !(await trigger(fields))) return;
    setStep((s) => Math.min(s + 1, 3));
  }

  async function submit() {
    setSubmitError("");
    const kinds = new Set(documents.map((d) => d.kind));
    if (!kinds.has("national_card") || !kinds.has("payslip")) {
      setSubmitError(t("errors.documentsRequired"));
      return;
    }
    if (!(await trigger())) return;
    setSubmitting(true);
    try {
      // Final draft flush, then the server re-validates everything.
      await fetch("/api/credit/draft", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form.getValues(), currentStep: step }),
      });
      const res = await fetch("/api/credit/submit", { method: "POST" });
      const data = (await res.json().catch(() => null)) as { application?: CreditApplication } | null;
      if (!res.ok || !data?.application) {
        setSubmitError(t("errors.submitFailed"));
        return;
      }
      setFinishedApp(data.application);
      void queryClient.invalidateQueries({ queryKey: ["credit-draft"] });
    } finally {
      setSubmitting(false);
    }
  }

  const err = (name: keyof WizardValues) =>
    formState.errors[name] ? (
      <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">{formState.errors[name]?.message}</p>
    ) : null;

  return (
    <div className="mx-auto max-w-3xl">
      {/* Stepper */}
      <ol className="flex items-center gap-1 sm:gap-2">
        {STEP_ICONS.map((Icon, i) => {
          const done = i < step;
          const active = i === step;
          return (
            <li key={i} className="flex flex-1 items-center gap-2 last:flex-none">
              <span
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                  active
                    ? "border-teal bg-teal text-teal-foreground"
                    : done
                      ? "border-teal text-teal"
                      : "border-border text-muted"
                }`}
              >
                {done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                <span className="hidden sm:inline">{t(`steps.${i}`)}</span>
              </span>
              {i < STEP_ICONS.length - 1 && <span className={`h-0.5 flex-1 ${done ? "bg-teal" : "bg-border"}`} />}
            </li>
          );
        })}
      </ol>

      <p className="mt-3 flex h-5 items-center gap-1.5 text-xs text-muted" aria-live="polite">
        {saveState === "saving" && (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t("saving")}
          </>
        )}
        {saveState === "saved" && (
          <>
            <Check className="h-3.5 w-3.5 text-teal" />
            {t("draftSaved")}
          </>
        )}
      </p>

      <div className="mt-2 rounded-3xl border border-border bg-surface p-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
          >
            {step === 0 && (
              <div className="space-y-4">
                <div>
                  <label className={labelClass} htmlFor="cw-name">{t("fullName")}</label>
                  <input id="cw-name" {...register("fullName")} className={inputClass} />
                  {err("fullName")}
                </div>
                <div>
                  <label className={labelClass} htmlFor="cw-nid">{t("nationalId")}</label>
                  <input
                    id="cw-nid"
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={10}
                    {...register("nationalId", {
                      setValueAs: (v: string) => toLatinDigits(String(v ?? "")).replace(/\D/g, "").slice(0, 10),
                    })}
                    className={`${inputClass} text-start`}
                  />
                  {err("nationalId")}
                </div>
                <div>
                  <label className={labelClass} htmlFor="cw-birth">{t("birthDate")}</label>
                  <input
                    id="cw-birth"
                    dir="ltr"
                    placeholder={locale === "fa" ? "1370/01/01" : "1991-03-21"}
                    {...register("birthDate")}
                    className={`${inputClass} text-start`}
                  />
                  <p className="mt-1 text-xs text-muted">{t("birthDateHint")}</p>
                  {err("birthDate")}
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <label className={labelClass} htmlFor="cw-job">{t("jobType")}</label>
                  <select id="cw-job" {...register("jobType")} className={inputClass} defaultValue="">
                    <option value="" disabled>{t("jobTypePlaceholder")}</option>
                    <option value="employee">{t("job.employee")}</option>
                    <option value="self_employed">{t("job.self_employed")}</option>
                    <option value="retired">{t("job.retired")}</option>
                    <option value="other">{t("job.other")}</option>
                  </select>
                  {err("jobType")}
                </div>
                <div>
                  <label className={labelClass} htmlFor="cw-employer">{t("employer")}</label>
                  <input id="cw-employer" {...register("employer")} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="cw-income">{t("monthlyIncome")}</label>
                  <Controller
                    control={control}
                    name="monthlyIncome"
                    render={({ field }) => (
                      <MoneyInput id="cw-income" locale={locale} value={field.value} onChange={field.onChange} invalid={!!formState.errors.monthlyIncome} />
                    )}
                  />
                  <p className="mt-1 text-xs text-muted">
                    {values.monthlyIncome > 0 && `${t("monthlyIncome")} = ${formatMoney(values.monthlyIncome, locale)}`}
                  </p>
                  {err("monthlyIncome")}
                </div>
                <div>
                  <label className={labelClass} htmlFor="cw-exp">{t("workExperienceYears")}</label>
                  <input
                    id="cw-exp"
                    type="number"
                    min={0}
                    max={60}
                    {...register("workExperienceYears", { valueAsNumber: true })}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div>
                  <label className={labelClass} htmlFor="cw-amount">{t("requestedAmount")}</label>
                  <Controller
                    control={control}
                    name="requestedAmount"
                    render={({ field }) => (
                      <MoneyInput id="cw-amount" locale={locale} value={field.value} onChange={field.onChange} invalid={!!formState.errors.requestedAmount} />
                    )}
                  />
                  <p className="mt-1 text-xs text-muted">
                    {values.requestedAmount > 0 && formatMoney(values.requestedAmount, locale)}
                  </p>
                  {err("requestedAmount")}
                </div>
                <p className="rounded-2xl bg-surface-muted p-4 text-sm text-muted">{t("amountHint")}</p>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                {DOC_KINDS.map(({ kind, required }) => (
                  <DocumentUploader
                    key={kind}
                    kind={kind}
                    label={t(`docKind.${kind}`)}
                    required={required}
                    locale={locale}
                    document={documents.find((d) => d.kind === kind)}
                    onUploaded={(doc) =>
                      setDocuments((prev) => [...prev.filter((d) => d.kind !== kind), doc])
                    }
                    onRemoved={(id) => setDocuments((prev) => prev.filter((d) => d.id !== id))}
                  />
                ))}

                <AiExtractPanel
                  documentId={documents.find((d) => d.kind === "national_card")?.id}
                  onApply={(suggestion) => {
                    // Explicit user-confirmed prefill of step 1 — the AI
                    // never writes the form on its own. Jump back to
                    // step 1 so the user reviews what was filled.
                    if (suggestion.fullName) setValue("fullName", suggestion.fullName, { shouldValidate: true, shouldDirty: true });
                    if (suggestion.nationalId) setValue("nationalId", suggestion.nationalId, { shouldValidate: true, shouldDirty: true });
                    if (suggestion.birthDate) setValue("birthDate", suggestion.birthDate, { shouldValidate: true, shouldDirty: true });
                    setStep(0);
                  }}
                />

                <div className="rounded-2xl border border-border p-4">
                  <h3 className="text-sm font-bold">{t("reviewTitle")}</h3>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                    <div><dt className="text-muted">{t("fullName")}</dt><dd className="font-semibold">{values.fullName}</dd></div>
                    <div><dt className="text-muted">{t("nationalId")}</dt><dd className="font-semibold" dir="ltr">{values.nationalId}</dd></div>
                    <div><dt className="text-muted">{t("birthDate")}</dt><dd className="font-semibold">{values.birthDate}</dd></div>
                    <div><dt className="text-muted">{t("monthlyIncome")}</dt><dd className="font-semibold">{formatMoney(values.monthlyIncome || 0, locale)}</dd></div>
                    <div><dt className="text-muted">{t("requestedAmount")}</dt><dd className="font-semibold">{formatMoney(values.requestedAmount || 0, locale)}</dd></div>
                    <div>
                      <dt className="text-muted">{t("reviewDate")}</dt>
                      <dd className="font-semibold">{formatDueDate(new Date(), locale)}</dd>
                    </div>
                  </dl>
                </div>
                {submitError && (
                  <p className="text-sm font-semibold text-red-600 dark:text-red-400">{submitError}</p>
                )}
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        <div className="mt-6 flex items-center justify-between gap-2 border-t border-border pt-4">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(s - 1, 0))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold transition hover:bg-surface-muted disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            {t("back")}
          </button>
          {step < 3 ? (
            <button
              type="button"
              onClick={() => void next()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-5 py-2.5 text-sm font-semibold text-teal-foreground transition hover:opacity-90"
            >
              {t("next")}
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submit()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal px-5 py-2.5 text-sm font-semibold text-teal-foreground transition hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {t("submit")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
