import { NextResponse } from "next/server";
import { requireApiRole } from "@/server/credit";
import { store } from "@/server/store";

/** One of the signed-in customer's orders (ownership enforced). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const order = await store.getOrder(id);
  if (!order || order.userId !== auth.session.userId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ order: { ...order } });
}
