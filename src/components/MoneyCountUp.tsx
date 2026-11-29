"use client";

import { formatMoney } from "@/lib/money";
import { CountUp } from "./CountUp";

/**
 * CountUp with money formatting bound on the CLIENT side.
 * A server component cannot pass a `format` function across the RSC
 * boundary, so pages pass (value, locale) and formatting happens here.
 */
export function MoneyCountUp({ value, locale }: { value: number; locale: "fa" | "en" }) {
  return <CountUp value={value} format={(n) => formatMoney(n, locale)} />;
}
