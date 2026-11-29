"use client";

import { Bell, CheckCheck } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { Notification } from "@/server/store";

/**
 * Notification bell (all panels). The persisted list comes from
 * GET /api/notifications; live updates arrive over the SSE stream
 * (/api/notifications/stream) — EventSource reconnects on its own,
 * and on every (re)connect the init event re-syncs list + unread
 * count from the server, so a dropped stream never loses a
 * notification, it only delays it.
 */
export function NotificationBell() {
  const t = useTranslations("Notifications");
  const locale = useLocale() as "fa" | "en";
  const reduceMotion = useReducedMotion();
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await fetch("/api/notifications").catch(() => null);
      if (!res?.ok || cancelled) return;
      const data = (await res.json()) as { notifications: Notification[]; unread: number };
      if (!cancelled) {
        setItems(data.notifications);
        setUnread(data.unread);
      }
    })();

    const source = new EventSource("/api/notifications/stream");
    source.onmessage = (event) => {
      if (cancelled) return;
      try {
        const payload = JSON.parse(event.data) as
          | { type: "init"; unread: number; notifications: Notification[] }
          | { type: "notification"; notification: Notification; unread: number };
        if (payload.type === "init") {
          setUnread(payload.unread);
          setItems(payload.notifications);
        } else {
          setUnread(payload.unread);
          setItems((prev) => [payload.notification, ...prev.filter((n) => n.id !== payload.notification.id)]);
        }
      } catch {
        // heartbeat comments and malformed frames are ignored
      }
    };
    return () => {
      cancelled = true;
      source.close();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open ]);

  async function markAllRead() {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => null);
    setUnread(0);
    setItems((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() })));
  }

  async function markOneRead(id: string) {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    setItems((prev) => prev.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n)));
    setUnread((u) => Math.max(0, u - 1));
  }

  const timeFormat = new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t("title")}
        aria-haspopup="true"
        aria-expanded={open}
        title={t("title")}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-muted"
      >
        <Bell className="h-4 w-4" />
        <AnimatePresence>
          {unread > 0 && (
            <motion.span
              key={unread}
              initial={reduceMotion ? false : { scale: 0.4 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              transition={{ type: "spring", stiffness: 500, damping: 18 }}
              className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-accent-foreground"
            >
              {unread.toLocaleString(locale === "fa" ? "fa-IR" : "en-US")}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      {open && (
        <div className="absolute end-0 z-50 mt-2 w-80 max-w-[85vw] rounded-3xl border border-border bg-surface p-2 shadow-xl">
          <div className="flex items-center justify-between px-2 py-1.5">
            <p className="text-sm font-bold">{t("title")}</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal transition hover:opacity-80"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t("markAllRead")}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted">{t("empty")}</p>
          ) : (
            <ul className="max-h-96 space-y-1 overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void markOneRead(n.id)}
                    className={`w-full rounded-2xl px-3 py-2.5 text-start transition hover:bg-surface-muted ${n.readAt ? "opacity-70" : ""}`}
                  >
                    <span className="flex items-center gap-2">
                      {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" />}
                      <span className="text-sm font-bold">{locale === "fa" ? n.titleFa : n.titleEn}</span>
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted">{locale === "fa" ? n.bodyFa : n.bodyEn}</span>
                    <span className="mt-0.5 block text-[11px] text-muted">{timeFormat.format(new Date(n.createdAt))}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
