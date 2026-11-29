import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { Calculator } from "./Calculator";

function renderCalculator() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Calculator />
    </NextIntlClientProvider>,
  );
}

describe("Calculator", () => {
  it("renders the engine result for the default inputs", () => {
    renderCalculator();
    // Defaults: 20,000,000 principal, 20% down, 6 months, 2%/month fee
    // financedBase 16,000,000; fee 1,920,000; total 17,920,000; base installment 2,986,666
    expect(screen.getByTestId("per-installment")).toHaveTextContent("2,986,666 Toman");
  });

  it("lists one row per installment", () => {
    renderCalculator();
    expect(screen.getAllByText(/^Installment \d+$/)).toHaveLength(6);
  });
});
