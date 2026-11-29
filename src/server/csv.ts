import { NextResponse } from "next/server";
import { formatJalali } from "@/lib/installments";
import type { Order } from "@/lib/orders";

/**
 * Phase 5 — CSV export helpers.
 * Files start with a UTF-8 BOM so Excel renders Persian text correctly;
 * headers are stable English keys, money is the raw integer Toman
 * (never a formatted string — exports are data, not display).
 */

function escapeCell(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(headers: string[], rows: (string | number)[][]): string {
  const lines = [headers.map(escapeCell).join(",")];
  for (const row of rows) lines.push(row.map(escapeCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`; // ﻿ = UTF-8 BOM
}

export function csvResponse(filename: string, csv: string): NextResponse {
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
}

/** Jalali date column for exports (yyyy/mm/dd), from an ISO timestamp. */
export function jalaliOf(iso: string): string {
  return formatJalali(new Date(iso));
}

export const ORDER_CSV_HEADERS = [
  "id",
  "created_at",
  "created_jalali",
  "user_id",
  "merchant_id",
  "product_id",
  "total_price",
  "down_payment",
  "financed_amount",
  "fee",
  "months",
  "status",
];

/** Shared by the admin export (all orders) and the merchant export (own orders only). */
export function ordersToCsv(orders: readonly Order[]): string {
  return buildCsv(
    ORDER_CSV_HEADERS,
    orders.map((o) => [
      o.id,
      o.createdAt,
      jalaliOf(o.createdAt),
      o.userId,
      o.merchantId,
      o.productId,
      o.totalPrice,
      o.downPayment,
      o.financedAmount,
      o.fee,
      o.months,
      o.status,
    ]),
  );
}
