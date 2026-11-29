import { assertMoney } from "./money";

/**
 * Credit application domain — pure functions and shared types.
 *
 * Used by the server store, the API routes, the customer wizard and the
 * admin queue alike, so the rules (national-code checksum, document
 * validation, the suggested-limit rule, the status state machine) live
 * in exactly one place and are unit-tested here.
 *
 * All money is integer Toman (see money.ts).
 */

export type CreditStatus = "draft" | "submitted" | "under_review" | "approved" | "rejected";

export type DocumentKind = "national_card" | "payslip" | "bank_statement";

export type JobType = "employee" | "self_employed" | "retired" | "other";

export interface CreditDocument {
  id: string;
  kind: DocumentKind;
  name: string;
  size: number; // bytes
  mime: string;
  /** Demo storage: the file itself as a data URL. Production: Blob key (Phase 7). */
  dataUrl: string;
  uploadedAt: string; // ISO timestamp
}

export interface AdminDecision {
  creditLimit?: number; // integer Toman, set on approval
  reason?: string; // required on rejection
  decidedBy: string; // admin user id
  decidedAt: string; // ISO timestamp
}

export interface CreditApplication {
  id: string;
  userId: string;
  phone: string;
  status: CreditStatus;
  currentStep: number; // wizard step 0..3
  // Step 1 — personal
  fullName: string;
  nationalId: string;
  birthDate: string; // Jalali (fa) or ISO (en) display string, as typed
  // Step 2 — employment
  jobType: JobType | "";
  employer: string;
  monthlyIncome: number; // integer Toman, 0 = not yet provided
  workExperienceYears: number;
  // Step 3 — amount
  requestedAmount: number; // integer Toman, 0 = not yet provided
  // Step 4 — documents + decision
  documents: CreditDocument[];
  adminDecision?: AdminDecision;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  submittedAt?: string; // ISO timestamp
}

/* ------------------------------------------------------------------ */
/* Iranian national code (کد ملی) checksum                             */
/* ------------------------------------------------------------------ */

/**
 * Validate an Iranian national code.
 * Rules: exactly 10 digits, not all identical, and the check digit
 * (10th) must satisfy: sum(digit[i] * (10 - i)) for i=0..8, mod 11;
 * if remainder < 2 the check digit equals the remainder, otherwise
 * it equals 11 - remainder.
 */
export function validateNationalCode(code: string): boolean {
  if (!/^\d{10}$/.test(code)) return false;
  if (/^(\d)\1{9}$/.test(code)) return false; // 1111111111 etc. pass the math but are invalid
  const digits = code.split("").map(Number);
  const sum = digits.slice(0, 9).reduce((acc, d, i) => acc + d * (10 - i), 0);
  const remainder = sum % 11;
  const check = digits[9];
  return remainder < 2 ? check === remainder : check === 11 - remainder;
}

/* ------------------------------------------------------------------ */
/* Document validation                                                 */
/* ------------------------------------------------------------------ */

export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_DOCUMENT_MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

export type DocumentValidation = { ok: true } | { ok: false; error: "unsupported_mime" | "too_large" | "empty" };

export function validateDocument(input: { mime: string; size: number }): DocumentValidation {
  if (!input.size || input.size <= 0) return { ok: false, error: "empty" };
  if (!(ALLOWED_DOCUMENT_MIMES as readonly string[]).includes(input.mime)) {
    return { ok: false, error: "unsupported_mime" };
  }
  if (input.size > MAX_DOCUMENT_BYTES) return { ok: false, error: "too_large" };
  return { ok: true };
}

/** Approximate decoded byte size of a base64 data URL payload. */
export function dataUrlByteSize(dataUrl: string): number {
  const base64 = dataUrl.split(",")[1] ?? "";
  return Math.floor((base64.length * 3) / 4);
}

/* ------------------------------------------------------------------ */
/* Suggested credit limit                                              */
/* ------------------------------------------------------------------ */

/**
 * The suggested-limit rule shown to admins:
 *   suggested = min(requestedAmount, 6 × monthlyIncome)
 * Six months of income is the ceiling — a conservative, explainable
 * affordability cap. The admin can override it in the decision form.
 */
export function suggestedCreditLimit(requestedAmount: number, monthlyIncome: number): number {
  assertMoney(requestedAmount, "requestedAmount");
  assertMoney(monthlyIncome, "monthlyIncome");
  return Math.min(requestedAmount, monthlyIncome * 6);
}

/* ------------------------------------------------------------------ */
/* Status state machine                                                */
/* ------------------------------------------------------------------ */

const TRANSITIONS: Record<CreditStatus, CreditStatus[]> = {
  draft: ["submitted"],
  submitted: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: [],
  rejected: [],
};

export function canTransition(from: CreditStatus, to: CreditStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/* ------------------------------------------------------------------ */
/* Submit completeness                                                 */
/* ------------------------------------------------------------------ */

export type CompletenessError =
  | "full_name"
  | "national_id"
  | "birth_date"
  | "job_type"
  | "monthly_income"
  | "requested_amount"
  | "document_national_card"
  | "document_payslip";

/** Everything that must be true before a draft may be submitted. */
export function validateApplicationForSubmit(
  app: Pick<
    CreditApplication,
    | "fullName"
    | "nationalId"
    | "birthDate"
    | "jobType"
    | "monthlyIncome"
    | "requestedAmount"
    | "documents"
  >,
): CompletenessError[] {
  const errors: CompletenessError[] = [];
  if (app.fullName.trim().length < 3) errors.push("full_name");
  if (!validateNationalCode(app.nationalId)) errors.push("national_id");
  if (app.birthDate.trim().length < 8) errors.push("birth_date");
  if (!app.jobType) errors.push("job_type");
  if (!Number.isSafeInteger(app.monthlyIncome) || app.monthlyIncome <= 0) errors.push("monthly_income");
  if (!Number.isSafeInteger(app.requestedAmount) || app.requestedAmount <= 0) errors.push("requested_amount");
  const kinds = new Set(app.documents.map((d) => d.kind));
  if (!kinds.has("national_card")) errors.push("document_national_card");
  if (!kinds.has("payslip")) errors.push("document_payslip");
  return errors;
}

export function isApplicationComplete(app: Parameters<typeof validateApplicationForSubmit>[0]): boolean {
  return validateApplicationForSubmit(app).length === 0;
}
