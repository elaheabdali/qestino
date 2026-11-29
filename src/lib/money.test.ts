import { describe, expect, it } from "vitest";
import { assertMoney, formatMoney, parseDigits } from "./money";

describe("formatMoney", () => {
  it("formats fa with Persian digits and تومان", () => {
    const out = formatMoney(1250000, "fa");
    expect(out).toContain("تومان");
    expect(out).toMatch(/[۰-۹]/); // contains Persian digits
    expect(out).not.toMatch(/[0-9]/); // no Latin digits
  });

  it("formats en with Latin digits, separators and Toman", () => {
    expect(formatMoney(1250000, "en")).toBe("1,250,000 Toman");
  });

  it("formats zero", () => {
    expect(formatMoney(0, "en")).toBe("0 Toman");
  });

  it("rejects floats and negatives", () => {
    expect(() => formatMoney(10.5, "en")).toThrow(RangeError);
    expect(() => formatMoney(-100, "fa")).toThrow(RangeError);
    expect(() => assertMoney(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});

describe("parseDigits", () => {
  it("parses Persian digits", () => {
    expect(parseDigits("۱۲۳۴۵")).toBe(12345);
  });
  it("parses Latin digits with separators", () => {
    expect(parseDigits("1,250,000")).toBe(1250000);
  });
  it("returns NaN for empty input", () => {
    expect(parseDigits("")).toBeNaN();
  });
});
