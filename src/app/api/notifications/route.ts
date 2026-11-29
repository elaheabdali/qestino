import { NextResponse } from "next/server";
import { getSession } from "@/server/auth";
import { store } from "@/server/store";

/** The signed-in user's own notifications (newest first) + unread count. Any role. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({
    notifications: await store.listNotifications(session.userId),
    unread: await store.countUnreadNotifications(session.userId),
  });
}
