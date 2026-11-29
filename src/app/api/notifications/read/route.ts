import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/auth";
import { store } from "@/server/store";

const bodySchema = z.object({ id: z.string().min(1).optional() }).catch({});

/** Mark one notification (with id) or all of the user's notifications as read. */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = bodySchema.parse(await req.json().catch(() => ({})));
  const marked = await store.markNotificationsRead(session.userId, parsed.id);
  return NextResponse.json({ ok: true, marked, unread: await store.countUnreadNotifications(session.userId) });
}
