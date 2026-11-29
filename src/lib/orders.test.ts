import { describe, expect, it } from "vitest";
import { latePenalty } from "./installments";
import {
  availableCredit,
  canAfford,
  commissionSplit,
  deriveInstallmentState,
  installmentPenalty,
  orderFinancedTotal,
  payoffTotal,
  usedCredit,
  type Order,
  type OrderInstallment,
} from "./orders";

function installment(partial: Partial<OrderInstallment> = {}): OrderInstallment {
  return {
    index: 1,
    amount: 8_400_000,
    dueDate: new Date(Date.UTC(2025, 1, 1)).toISOString(),
    status: "unpaid",
    ...partial,
  };
}

function order(partial: Partial<Order> = {}): Order {
  return {
    id: "o1",
    userId: "u_customer",
    merchantId: "m_digitech",
    productId: "p_phone",
    totalPrice: 10_000_000,
    downPayment: 2_500_000,
    downPaymentPercent: 25,
    financedAmount: 7_500_000,
    fee: 900_000,
    months: 6,
    status: "active",
    // Phase 4: credit usage is derived from UNPAID installments, so the
    // fixture carries a real schedule summing to the financed total —
    // the assertions below are unchanged from Phase 3.
    schedule: [installment()],
    createdAt: new Date(2025, 0, 1).toISOString(),
    updatedAt: new Date(2025, 0, 1).toISOString(),
    ...partial,
  };
}

describe("credit usage", () => {
  it("used credit is the financed total (base + fee) of active orders", () => {
    expect(orderFinancedTotal(order())).toBe(8_400_000);
    expect(
      usedCredit([
        order(),
        order({ id: "o2", financedAmount: 1_000_000, fee: 60_000, schedule: [installment({ amount: 1_060_000 })] }),
      ]),
    ).toBe(9_460_000);
  });

  it("paying an installment releases exactly its amount of credit", () => {
    const o = order({
      schedule: [installment({ index: 1, amount: 3_000_000 }), installment({ index: 2, amount: 5_400_000 })],
    });
    expect(usedCredit([o])).toBe(8_400_000);
    o.schedule[0].status = "paid";
    expect(usedCredit([o])).toBe(5_400_000);
    o.schedule[1].status = "paid";
    o.status = "completed";
    expect(usedCredit([o])).toBe(0);
  });

  it("pending, failed and cancelled orders consume no credit", () => {
    const orders = [
      order({ id: "a", status: "payment_pending" }),
      order({ id: "b", status: "payment_failed" }),
      order({ id: "c", status: "cancelled" }),
    ];
    expect(usedCredit(orders)).toBe(0);
  });

  it("available credit is limit minus used, floored at zero", () => {
    expect(availableCredit(10_000_000, [order()])).toBe(1_600_000);
    expect(availableCredit(5_000_000, [order()])).toBe(0);
    expect(availableCredit(0, [])).toBe(0);
  });

  it("canAfford blocks a purchase whose financed total exceeds available credit", () => {
    const orders = [order()]; // 8,400,000 used of a 10,000,000 limit → 1,600,000 left
    expect(canAfford(10_000_000, orders, 1_600_000)).toBe(true);
    expect(canAfford(10_000_000, orders, 1_600_001)).toBe(false);
    expect(canAfford(10_000_000, orders, 74_000_000)).toBe(false);
  });
});

describe("derived installment state (Phase 4)", () => {
  const due = new Date(Date.UTC(2025, 5, 15)); // 2025-06-15
  const inst = (status: "unpaid" | "paid") =>
    installment({ amount: 1_000_000, dueDate: due.toISOString(), status });

  it("derives paid / overdue / due-soon / upcoming from due date and today — nothing is stored", () => {
    expect(deriveInstallmentState(inst("paid"), new Date(Date.UTC(2025, 5, 20)))).toBe("paid");
    expect(deriveInstallmentState(inst("unpaid"), new Date(Date.UTC(2025, 5, 16)))).toBe("overdue");
    expect(deriveInstallmentState(inst("unpaid"), new Date(Date.UTC(2025, 5, 15)))).toBe("due_soon");
    expect(deriveInstallmentState(inst("unpaid"), new Date(Date.UTC(2025, 5, 12)))).toBe("due_soon");
    expect(deriveInstallmentState(inst("unpaid"), new Date(Date.UTC(2025, 5, 11)))).toBe("upcoming");
  });

  it("accrued penalty equals the engine output for the elapsed days, and is capped", () => {
    const asOf = new Date(Date.UTC(2025, 5, 25)); // 10 days late
    const expected = latePenalty({ dueDate: due, paidDate: asOf, installmentAmount: 1_000_000 });
    expect(expected).toBe(10_000); // 0.1%/day × 10 days × 1,000,000
    expect(installmentPenalty(inst("unpaid"), asOf)).toBe(expected);
    const veryLate = new Date(Date.UTC(2028, 5, 15)); // years late → cap at the amount
    expect(installmentPenalty(inst("unpaid"), veryLate)).toBe(1_000_000);
  });

  it("on-time and paid installments accrue no penalty", () => {
    expect(installmentPenalty(inst("unpaid"), new Date(Date.UTC(2025, 5, 15)))).toBe(0);
    expect(installmentPenalty(inst("unpaid"), new Date(Date.UTC(2025, 5, 1)))).toBe(0);
    expect(installmentPenalty(inst("paid"), new Date(Date.UTC(2025, 5, 25)))).toBe(0);
  });
});

describe("early payoff total (Phase 4)", () => {
  it("sums unpaid amounts plus penalties on overdue installments only", () => {
    const asOf = new Date(Date.UTC(2025, 5, 25));
    const o = order({
      schedule: [
        installment({ index: 1, amount: 500_000, dueDate: new Date(Date.UTC(2025, 4, 15)).toISOString(), status: "paid" }),
        // overdue by 10 days → penalty 10,000
        installment({ index: 2, amount: 1_000_000, dueDate: new Date(Date.UTC(2025, 5, 15)).toISOString() }),
        // future → no penalty, no fee rebate
        installment({ index: 3, amount: 1_000_000, dueDate: new Date(Date.UTC(2025, 6, 15)).toISOString() }),
      ],
    });
    expect(payoffTotal(o, asOf)).toBe(2_010_000);
  });

  it("is zero when everything is paid", () => {
    const o = order({ schedule: [installment({ status: "paid" })] });
    expect(payoffTotal(o, new Date(Date.UTC(2025, 5, 25)))).toBe(0);
  });
});

describe("commissionSplit", () => {
  it("splits price into commission and merchant amount that sum back exactly", () => {
    const { commission, merchantAmount } = commissionSplit(32_500_000, 4);
    expect(commission).toBe(1_300_000);
    expect(merchantAmount).toBe(31_200_000);
    expect(commission + merchantAmount).toBe(32_500_000);
  });

  it("handles zero commission", () => {
    expect(commissionSplit(1_000_000, 0)).toEqual({ commission: 0, merchantAmount: 1_000_000 });
  });
});
