import { requireApiRole } from "@/server/credit";
import { csvResponse, ordersToCsv } from "@/server/csv";
import { store } from "@/server/store";

/** Admin CSV export of all orders (raw integer Toman, ISO + Jalali dates). */
export async function GET() {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  return csvResponse("qestino-orders.csv", ordersToCsv(await store.listOrders()));
}
