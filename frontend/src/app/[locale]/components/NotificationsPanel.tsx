"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";
import { ConfirmDialog } from "./workout-builder/UiHelpers";

export type NotificationItem = {
  id: number;
  type: "comment" | "reply" | "log" | "cycle_assigned" | "cycle_default";
  title: string;
  message: string | null;
  cycle_id: number | null;
  day_number: number | null;
  workout_id: number | null;
  comment_id: number | null;
  actor_id: number | null;
  is_read: boolean;
  created_at: string;
};

const POLL_MS = 30_000;

// ─────────────────────────────────────────────
// Data hook — polls while the tab is visible
// ─────────────────────────────────────────────

export function useNotifications(enabled: boolean) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped by every change, so a slow poll that started earlier can't undo it.
  const version = useRef(0);

  const refresh = useCallback(async () => {
    const v = version.current;
    try {
      const res = await api.get<{ items: NotificationItem[]; unread_count: number }>("/notifications");
      if (v !== version.current) return;
      setItems(res.items);
      setUnread(res.unread_count);
      setError(null);
    } catch (err) {
      if (v !== version.current) return;
      setError(getErrorMessage(err, "Could not load notifications."));
    } finally {
      if (v === version.current) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const tick = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [enabled, refresh]);

  const change = useCallback(async (call: () => Promise<unknown>, quiet = false) => {
    if (!quiet) setBusy(true);
    try {
      await call();
      version.current++;
      await refresh();
    } catch (err) {
      setError(getErrorMessage(err, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  return {
    items, unread, loaded, error, busy, refresh,
    markRead: (id: number) => change(() => api.put(`/notifications/${id}/read`), true),
    markAllRead: () => change(() => api.put("/notifications/read-all")),
    clearAll: () => change(() => api.delete("/notifications")),
  };
}

export type NotificationsState = ReturnType<typeof useNotifications>;

// ─────────────────────────────────────────────
// UI
// ─────────────────────────────────────────────

const PATHS = {
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  comment: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  reply: "M9 14 4 9l5-5M20 20v-7a4 4 0 0 0-4-4H4",
  log: "M9 4h6M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1ZM8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 12h6M9 16h4",
  cycle: "M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
  check: "M20 6 9 17l-5-5",
  checks: "M18 6 7 17l-5-5M22 10l-7.5 7.5L13 16",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-.9 12.1A2 2 0 0 1 16.1 20H7.9a2 2 0 0 1-2-1.9L5 6",
} as const;

function Icon({ name, size = 18, stroke = 1.9 }: { name: keyof typeof PATHS; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

const TYPE_STYLE: Record<NotificationItem["type"], { icon: keyof typeof PATHS; unread: string }> = {
  comment: { icon: "comment", unread: "bg-sky-500/15 text-sky-300" },
  reply: { icon: "reply", unread: "bg-violet-500/15 text-violet-300" },
  log: { icon: "log", unread: "bg-amber-400/15 text-amber-300" },
  cycle_assigned: { icon: "cycle", unread: "bg-[#B4E3BD]/15 text-[#B4E3BD]" },
  cycle_default: { icon: "cycle", unread: "bg-[#B4E3BD]/15 text-[#B4E3BD]" },
};

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const min = Math.floor((Date.now() - then) / 60_000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function NotificationsPanel({
  state,
  onOpen,
}: {
  state: NotificationsState;
  onOpen: (n: NotificationItem) => void;
}) {
  const { items, unread, loaded, error, busy, refresh, markRead, markAllRead, clearAll } = state;
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const shown = filter === "unread" ? items.filter((n) => !n.is_read) : items;

  return (
    <div className="px-5 py-8 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-3xl">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Notifications</h1>
            <p className="mt-1 text-sm text-gray-400">
              {unread > 0 ? `${unread} unread` : "You're all caught up."}
            </p>
          </div>
          {items.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={markAllRead} disabled={busy || unread === 0}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-800 px-3.5 py-2 text-xs font-semibold text-gray-300 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD] disabled:cursor-not-allowed disabled:opacity-40">
                <Icon name="checks" size={14} /> Mark all as read
              </button>
              <button type="button" onClick={() => setConfirmClear(true)} disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-900/50 px-3.5 py-2 text-xs font-semibold text-red-400/90 transition hover:border-red-500/60 hover:bg-red-950/30 disabled:cursor-not-allowed disabled:opacity-40">
                <Icon name="trash" size={14} /> Clear all
              </button>
            </div>
          )}
        </header>

        {items.length > 0 && (
          <div className="mb-4 flex gap-2" role="group" aria-label="Filter notifications">
            {(["all", "unread"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition ${filter === f
                  ? "border-[#B4E3BD] bg-[#B4E3BD] text-black"
                  : "border-gray-800 bg-gray-900/60 text-gray-400 hover:border-gray-600 hover:text-white"}`}>
                {f === "all" ? "All" : `Unread${unread > 0 ? ` (${unread})` : ""}`}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-400">
            <span>{error}</span>
            <button type="button" onClick={refresh} className="shrink-0 font-semibold underline underline-offset-4">Try again</button>
          </div>
        )}

        {!loaded && (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-800 bg-gray-900/40 px-6 py-12 text-sm text-gray-500">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />
            Loading…
          </div>
        )}

        {loaded && shown.length === 0 && !error && (
          <div className="flex flex-col items-center rounded-3xl border border-dashed border-gray-800 bg-gray-900/30 px-6 py-14 text-center">
            <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#B4E3BD]/10 text-[#B4E3BD]">
              <Icon name="bell" size={22} />
            </span>
            <p className="text-sm font-semibold text-gray-200">
              {filter === "unread" && items.length > 0 ? "No unread notifications" : "No notifications yet"}
            </p>
            <p className="mt-1 max-w-xs text-sm text-gray-500">
              New comments, replies, workout logs and cycles will show up here.
            </p>
          </div>
        )}

        {shown.length > 0 && (
          <ul className="space-y-2.5">
            {shown.map((n) => {
              const s = TYPE_STYLE[n.type] ?? TYPE_STYLE.comment;
              return (
                <li key={n.id}
                  className={`flex items-stretch rounded-2xl border transition ${n.is_read
                    ? "border-gray-800 bg-gray-900/30"
                    : "border-[#B4E3BD]/40 bg-[#B4E3BD]/[0.06]"}`}>
                  <button type="button" onClick={() => onOpen(n)}
                    className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl px-4 py-3.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/50">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${n.is_read ? "bg-gray-800/60 text-gray-500" : s.unread}`}>
                      <Icon name={s.icon} size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`flex items-center gap-2 text-sm ${n.is_read ? "font-medium text-gray-400" : "font-semibold text-white"}`}>
                        {!n.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-[#B4E3BD]" aria-label="Unread" />}
                        <span className="min-w-0 [overflow-wrap:anywhere]">{n.title}</span>
                      </span>
                      {n.message && (
                        <span className={`mt-0.5 line-clamp-2 block text-xs leading-relaxed [overflow-wrap:anywhere] ${n.is_read ? "text-gray-600" : "text-gray-400"}`}>
                          {n.message}
                        </span>
                      )}
                      <span className="mt-1 block text-[11px] text-gray-600">{timeAgo(n.created_at)}</span>
                    </span>
                  </button>
                  {n.is_read ? (
                    <span className="me-4 flex shrink-0 items-center text-gray-700" title="Read"><Icon name="check" size={16} /></span>
                  ) : (
                    <button type="button" onClick={() => markRead(n.id)} aria-label="Mark as read" title="Mark as read"
                      className="me-3 flex h-10 w-10 shrink-0 items-center justify-center self-center rounded-full border border-[#B4E3BD]/40 text-[#B4E3BD] transition hover:bg-[#B4E3BD] hover:text-black">
                      <Icon name="check" size={17} stroke={2.4} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {items.length > 0 && (
          <p className="mt-4 text-xs text-gray-600">Read notifications are removed automatically after 30 days.</p>
        )}
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear all notifications"
        message={`Delete all ${items.length}${items.length >= 100 ? "+" : ""} notifications? This cannot be undone.`}
        confirmLabel="Clear all"
        onConfirm={() => { setConfirmClear(false); clearAll(); }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}