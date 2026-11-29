import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/auth";
import { store } from "@/server/store";

const bodySchema = z.object({ id: z.string().min(1).optional() });

/**
 * Mark one notification (with id) or all of the user's notifications
 * as read.
 *
 * Body contract (Phase 9): an empty body means "all", but a body that
 * IS sent must match the schema — previously a schema-level .catch()
 * silently rewrote a malformed body (e.g. a numeric id) into "mark
 * everything read", which is exactly the kind of quiet coercion input
 * validation exists to prevent. Malformed input is now a 400.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const raw = await req.text();
  let id: string | undefined;
  if (raw.trim().length > 0) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    id = parsed.data.id;
  }
  const marked = await store.markNotificationsRead(session.userId, id);
  return NextResponse.json({ ok: true, marked, unread: await store.countUnreadNotifications(session.userId) });
}
