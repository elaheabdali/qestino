import { describe, expect, it } from "vitest";
import {
  canTransition,
  suggestedCreditLimit,
  validateApplicationForSubmit,
  validateDocument,
  validateNationalCode,
  type CreditApplication,
} from "./credit";

describe("validateNationalCode", () => {
  it("accepts real codes that satisfy the checksum", () => {
    expect(validateNationalCode("0499370899")).toBe(true);
    expect(validateNationalCode("0010350829")).toBe(true);
  });

  it("rejects a wrong check digit", () => {
    expect(validateNationalCode("0499370890")).toBe(false);
    expect(validateNationalCode("0010350820")).toBe(false);
  });

  it("rejects all-identical digits even though they pass the math", () => {
    expect(validateNationalCode("1111111111")).toBe(false);
    expect(validateNationalCode("0000000000")).toBe(false);
  });

  it("rejects wrong length and non-digits", () => {
    expect(validateNationalCode("049937089")).toBe(false);
    expect(validateNationalCode("04993708991")).toBe(false);
    expect(validateNationalCode("049937089a")).toBe(false);
    expect(validateNationalCode("")).toBe(false);
  });
});

describe("suggestedCreditLimit", () => {
  it("is 6x monthly income when that is lower than requested", () => {
    expect(suggestedCreditLimit(100_000_000, 10_000_000)).toBe(60_000_000);
  });

  it("is the requested amount when that is lower than 6x income", () => {
    expect(suggestedCreditLimit(30_000_000, 10_000_000)).toBe(30_000_000);
  });

  it("rejects non-integer money", () => {
    expect(() => suggestedCreditLimit(10.5, 1000)).toThrow(RangeError);
  });
});

describe("credit status state machine", () => {
  it("allows the happy path draft -> submitted -> under_review -> approved", () => {
    expect(canTransition("draft", "submitted")).toBe(true);
    expect(canTransition("submitted", "under_review")).toBe(true);
    expect(canTransition("under_review", "approved")).toBe(true);
    expect(canTransition("under_review", "rejected")).toBe(true);
    expect(canTransition("submitted", "approved")).toBe(true);
  });

  it("forbids skipping and backwards transitions", () => {
    expect(canTransition("draft", "approved")).toBe(false);
    expect(canTransition("draft", "under_review")).toBe(false);
    expect(canTransition("submitted", "draft")).toBe(false);
    expect(canTransition("approved", "rejected")).toBe(false);
    expect(canTransition("rejected", "submitted")).toBe(false);
  });
});

function completeApp(): CreditApplication {
  return {
    id: "app_1",
    userId: "u_customer",
    phone: "09120000001",
    status: "draft",
    currentStep: 3,
    fullName: "Elahe Abdali",
    nationalId: "0499370899",
    birthDate: "1370/01/01",
    jobType: "employee",
    employer: "Bioarc",
    monthlyIncome: 40_000_000,
    workExperienceYears: 3,
    requestedAmount: 50_000_000,
    documents: [
      { id: "d1", kind: "national_card", name: "card.jpg", size: 1000, mime: "image/jpeg", dataUrl: "data:image/jpeg;base64,x", uploadedAt: "2026-01-01T00:00:00.000Z" },
      { id: "d2", kind: "payslip", name: "pay.pdf", size: 2000, mime: "application/pdf", dataUrl: "data:application/pdf;base64,x", uploadedAt: "2026-01-01T00:00:00.000Z" },
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("validateApplicationForSubmit", () => {
  it("accepts a complete application", () => {
    expect(validateApplicationForSubmit(completeApp())).toEqual([]);
  });

  it("flags a bad national code and missing income", () => {
    const app = { ...completeApp(), nationalId: "1111111111", monthlyIncome: 0 };
    const errors = validateApplicationForSubmit(app);
    expect(errors).toContain("national_id");
    expect(errors).toContain("monthly_income");
  });

  it("requires both the national card and the payslip", () => {
    const noDocs = { ...completeApp(), documents: [] };
    expect(validateApplicationForSubmit(noDocs)).toEqual(
      expect.arrayContaining(["document_national_card", "document_payslip"]),
    );
    const onlyCard = {
      ...completeApp(),
      documents: completeApp().documents.filter((d) => d.kind === "national_card"),
    };
    expect(validateApplicationForSubmit(onlyCard)).toEqual(["document_payslip"]);
  });

  it("flags an empty application on every field", () => {
    const empty = {
      ...completeApp(),
      fullName: "",
      nationalId: "",
      birthDate: "",
      jobType: "" as const,
      monthlyIncome: 0,
      requestedAmount: 0,
      documents: [],
    };
    expect(validateApplicationForSubmit(empty)).toHaveLength(8);
  });
});

describe("validateDocument", () => {
  it("accepts allowed mimes within the size limit", () => {
    expect(validateDocument({ mime: "image/jpeg", size: 500_000 })).toEqual({ ok: true });
    expect(validateDocument({ mime: "application/pdf", size: 2 * 1024 * 1024 })).toEqual({ ok: true });
  });

  it("rejects unsupported mimes", () => {
    expect(validateDocument({ mime: "image/gif", size: 1000 })).toEqual({ ok: false, error: "unsupported_mime" });
    expect(validateDocument({ mime: "text/plain", size: 1000 })).toEqual({ ok: false, error: "unsupported_mime" });
  });

  it("rejects files over 2 MB and empty files", () => {
    expect(validateDocument({ mime: "image/png", size: 2 * 1024 * 1024 + 1 })).toEqual({
      ok: false,
      error: "too_large",
    });
    expect(validateDocument({ mime: "image/png", size: 0 })).toEqual({ ok: false, error: "empty" });
  });
});
