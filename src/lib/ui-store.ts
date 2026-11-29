import { create } from "zustand";

/**
 * Zustand holds ephemeral client UI state (here: the calculator inputs).
 * Server state belongs to TanStack Query, session/role to the cookie —
 * each tool for the layer it is good at.
 */
interface CalculatorState {
  amount: number;
  months: number;
  downPaymentPercent: number;
  setAmount: (v: number) => void;
  setMonths: (v: number) => void;
  setDownPaymentPercent: (v: number) => void;
}

export const useCalculatorStore = create<CalculatorState>((set) => ({
  amount: 20_000_000,
  months: 6,
  downPaymentPercent: 20,
  setAmount: (amount) => set({ amount }),
  setMonths: (months) => set({ months }),
  setDownPaymentPercent: (downPaymentPercent) => set({ downPaymentPercent }),
}));
