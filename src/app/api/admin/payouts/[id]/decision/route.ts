import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/server/credit";
import { settlementErrorResponse } from "@/server/settlement-http";
import { decidePayout } from "@/server/settlements";

const bodySchema = z.object({
  approve: z.boolean(),
  note: z.string().max(500).optional(),
});

/** Admin decision on a payout request — exactly once; approval posts the payout debit. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  try {
    const payout = await decidePayout({
      adminId: auth.session.userId,
      requestId: id,
      approve: parsed.data.approve,
      note: parsed.data.note,
    });
    return NextResponse.json({ payout });
  } catch (error) {
    const mapped = settlementErrorResponse(error);
    if (mapped) return mapped;
    throw error;
  }
}
