import { describe, expect, it, vi } from "vitest";
import type { Order } from "@/lib/orders";
import { createSessionValue } from "@/server/auth";
import { buildCsv, ordersToCsv } from "@/server/csv";
import { store } from "@/server/store";

/**
 * Phase 5 CSV tests: content shape (BOM, English header keys, a data
 * row with raw integer Toman + Jalali column) and the admin guard on
 * the export route (anonymous → 401, customer → 403, admin → 200).
 */

const sessionHolder: { value?: string } = {};

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "qestino_session" && sessionHolder.value ? { value: sessionHolder.value } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));

const order: Order = {
  id: "o_csv",
  userId: "u_customer",
  merchantId: "m_digitech",
  productId: "p_phone",
  totalPrice: 32_500_000,
  downPayment: 8_125_000,
  downPaymentPercent: 25,
  financedAmount: 24_375_000,
  fee: 2_925_000,
  months: 6,
  status: "active",
  schedule: [],
  createdAt: "2026-11-29T10:00:00.000Z",
  updatedAt: "2026-11-29T10:00:00.000Z",
};

describe("csv building", () => {
  it("starts with a UTF-8 BOM and the English header keys", () => {
    const csv = buildCsv(["a", "b"], [[1, 2]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.replace(/^﻿/, "").split("\r\n")[0]).toBe("a,b");
  });

  it("orders CSV has the header row and one raw-Toman data row with a Jalali date", () => {
    const csv = ordersToCsv([order]);
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "id,created_at,created_jalali,user_id,merchant_id,product_id,total_price,down_payment,financed_amount,fee,months,status",
    );
    expect(lines).toHaveLength(2);
    const cells = lines[1].split(",");
    expect(cells[0]).toBe("o_csv");
    expect(cells[2]).toMatch(/^1405\/\d{2}\/\d{2}$/); // Jalali date column
    expect(cells[6]).toBe("32500000"); // raw integer Toman, unformatted
    expect(cells[11]).toBe("active");
  });
});

describe("admin orders export route guard", () => {
  it("rejects anonymous (401) and customer (403) callers, serves admins", async () => {
    const { GET } = await import("@/app/api/admin/export/orders/route");
    sessionHolder.value = undefined;
    expect((await GET()).status).toBe(401);

    const customer = await store.findUserById("u_customer");
    if (!customer) throw new Error("no customer user");
    sessionHolder.value = createSessionValue(customer);
    expect((await GET()).status).toBe(403);

    const admin = await store.findUserById("u_admin");
    if (!admin) throw new Error("no admin user");
    sessionHolder.value = createSessionValue(admin);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    // res.text() would strip the BOM in UTF-8 decoding — check raw bytes.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain("created_jalali");
  });
});
