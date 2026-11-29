import { NextResponse } from "next/server";
import { z } from "zod";
import { setSessionCookie, verifyOtp } from "@/server/auth";
import { roleHome } from "@/i18n/routing";

const bodySchema = z.object({
  phone: z.string().regex(/^09\d{9}$/),
  code: z.string().regex(/^\d{5}$/),
});

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }
  const user = await verifyOtp(parsed.data.phone, parsed.data.code);
  if (!user) {
    return NextResponse.json({ error: "invalid_or_expired_code" }, { status: 401 });
  }
  await setSessionCookie(user);
  return NextResponse.json({ ok: true, role: user.role, redirectTo: roleHome[user.role] });
}
