import { describe, expect, it } from "vitest";
import { buildSchedule, formatJalali, latePenalty } from "./installments";

const START = new Date(Date.UTC(2025, 0, 15)); // 2025-01-15

describe("buildSchedule", () => {
  it("sums exactly to the financed total (sum invariant)", () => {
    const s = buildSchedule({ principal: 10_000_001, downPaymentPercent: 0, months: 3, startDate: START });
    const sum = s.installments.reduce((a, i) => a + i.amount, 0);
    expect(sum).toBe(s.financedTotal);
  });

  it("puts the rounding remainder on the LAST installment", () => {
    // fee 0 => financedTotal = 100, 100/3 = 33 r1 => [33, 33, 34]
    const s = buildSchedule({ principal: 100, downPaymentPercent: 0, months: 3, feeRatePerMonth: 0, startDate: START });
    expect(s.installments.map((i) => i.amount)).toEqual([33, 33, 34]);
  });

  it("applies the down payment before financing", () => {
    const s = buildSchedule({ principal: 1_000_000, downPaymentPercent: 20, months: 4, feeRatePerMonth: 0, startDate: START });
    expect(s.downPayment).toBe(200_000);
    expect(s.financedBase).toBe(800_000);
    expect(s.installments.every((i) => i.amount === 200_000)).toBe(true);
  });

  it("computes the service fee as financedBase * rate * months", () => {
    const s = buildSchedule({ principal: 1_000_000, downPaymentPercent: 0, months: 6, feeRatePerMonth: 0.02, startDate: START });
    expect(s.serviceFee).toBe(120_000);
    expect(s.financedTotal).toBe(1_120_000);
  });

  it("generates monthly due dates starting one month after start", () => {
    const s = buildSchedule({ principal: 300_000, downPaymentPercent: 0, months: 3, feeRatePerMonth: 0, startDate: START });
    expect(s.installments[0].dueDate.getUTCMonth()).toBe(1); // February
    expect(s.installments[2].dueDate.getUTCMonth()).toBe(3); // April
    expect(s.installments.map((i) => i.index)).toEqual([1, 2, 3]);
  });

  it("rejects invalid inputs", () => {
    expect(() => buildSchedule({ principal: 0, downPaymentPercent: 0, months: 3 })).toThrow(RangeError);
    expect(() => buildSchedule({ principal: -5, downPaymentPercent: 0, months: 3 })).toThrow(RangeError);
    expect(() => buildSchedule({ principal: 1000, downPaymentPercent: 0, months: 0 })).toThrow(RangeError);
    expect(() => buildSchedule({ principal: 1000, downPaymentPercent: 0, months: 25 })).toThrow(RangeError);
    expect(() => buildSchedule({ principal: 1000, downPaymentPercent: 95, months: 3 })).toThrow(RangeError);
    expect(() => buildSchedule({ principal: 1000.5, downPaymentPercent: 0, months: 3 })).toThrow(RangeError);
  });
});

describe("latePenalty", () => {
  const due = new Date(Date.UTC(2025, 0, 15));

  it("is 0 when paid on or before the due date", () => {
    expect(latePenalty({ dueDate: due, paidDate: due, installmentAmount: 100_000 })).toBe(0);
    expect(latePenalty({ dueDate: due, paidDate: new Date(Date.UTC(2025, 0, 10)), installmentAmount: 100_000 })).toBe(0);
  });

  it("charges amount * daily rate * days late", () => {
    // 10 days late, 0.1%/day on 100,000 => 1,000
    const paid = new Date(Date.UTC(2025, 0, 25));
    expect(latePenalty({ dueDate: due, paidDate: paid, installmentAmount: 100_000 })).toBe(1000);
  });

  it("is capped at the installment amount", () => {
    const paid = new Date(Date.UTC(2028, 0, 15)); // ~3 years late
    expect(latePenalty({ dueDate: due, paidDate: paid, installmentAmount: 50_000 })).toBe(50_000);
  });
});

describe("formatJalali", () => {
  it("converts a Gregorian date to Jalali", () => {
    // 2025-01-15 UTC == 1403/10/26
    expect(formatJalali(new Date(Date.UTC(2025, 0, 15)))).toBe("1403/10/26");
  });
});
