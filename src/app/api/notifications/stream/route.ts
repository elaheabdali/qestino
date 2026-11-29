import { getSession } from "@/server/auth";
import { subscribeToNotifications } from "@/server/notifications";
import { store } from "@/server/store";

/**
 * Server-Sent Events stream for the signed-in user's notifications.
 *
 * Transport choice (see README, Phase 6): notifications are one-way
 * (server → client), so SSE is the right tool — it is plain HTTP
 * (works on serverless, no upgrade handshake), auto-reconnects in the
 * browser via EventSource, and sits behind subscribeToNotifications()
 * so the transport can change without touching producers. The stream
 * is a live hint; the persisted records (GET /api/notifications) are
 * the source of truth, so a missed event is never a lost notification.
 *
 * Protocol: an initial { type: "init", unread, notifications } event,
 * then { type: "notification", notification, unread } per event, and
 * a `: ping` comment heartbeat every 25s to keep proxies from
 * idling the connection out.
 */

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  const userId = session.userId;
  const encoder = new TextEncoder();
  const initialUnread = await store.countUnreadNotifications(userId);
  const initialNotifications = (await store.listNotifications(userId)).slice(0, 20);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const sendEvent = (payload: unknown) => send(`data: ${JSON.stringify(payload)}\n\n`);

      sendEvent({
        type: "init",
        unread: initialUnread,
        notifications: initialNotifications,
      });

      const unsubscribe = subscribeToNotifications(userId, async (notification) => {
        sendEvent({ type: "notification", notification, unread: await store.countUnreadNotifications(userId) });
      });

      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
