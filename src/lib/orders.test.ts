import { describe, expect, it } from "vitest";
import { availableCredit, canAfford, commissionSplit, orderFinancedTotal, usedCredit, type Order } from "./orders";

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
    schedule: [],
    createdAt: new Date(2025, 0, 1).toISOString(),
    updatedAt: new Date(2025, 0, 1).toISOString(),
    ...partial,
  };
}

describe("credit usage", () => {
  it("used credit is the financed total (base + fee) of active orders", () => {
    expect(orderFinancedTotal(order())).toBe(8_400_000);
    expect(usedCredit([order(), order({ id: "o2", financedAmount: 1_000_000, fee: 60_000 })])).toBe(9_460_000);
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
