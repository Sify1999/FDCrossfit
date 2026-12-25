"""Messages redesign, scroll fix, and log notification -> athlete's day.

Run AFTER apply_log_reply.py, from the repository root:
    python apply_messages_update.py
Everything is checked first. If anything doesn't match, nothing is written.
"""

from pathlib import Path

COMP = "frontend/src/app/[locale]/components/"
PANEL = COMP + "DirectMessagesPanel.tsx"

PANEL_SOURCE = r'''"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DmConversation, DmMessage, useDirectMessages } from "@/lib/use-direct-messages";
import { api } from "@/lib/api-client";
import NewConversationModal from "./NewConversationModal";
import { LogReplyCard, type LogReply } from "./LogReply";
import { useBodyScrollLock } from "./useScrollLock";

type DmState = ReturnType<typeof useDirectMessages>;

const PATHS = {
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  plus: "M12 5v14M5 12h14",
  back: "M15 18l-6-6 6-6",
  check: "M18 6 7 17l-5-5M22 10l-7.5 7.5L13 16",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  search: "M21 21l-4.3-4.3M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z",
};

function Ico({ name, size = 18 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

const nameOf = (c: DmConversation) => c.other_user.full_name || c.other_user.username;
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === new Date().toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const listTime = (iso: string) =>
  dayLabel(iso) === "Today"
    ? clock(iso)
    : new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Avatar({ name, unread }: { name: string; unread?: boolean }) {
  return (
    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-sm font-bold text-[#B4E3BD]">
      {name.trim().slice(0, 2).toUpperCase()}
      {unread && <span className="absolute -end-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-gray-950 bg-[#B4E3BD]" />}
    </span>
  );
}

const Spinner = () => (
  <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />
);

/** Phone layout: the open chat covers the screen and follows the keyboard. */
function useMobileChat(open: boolean) {
  const [mobile, setMobile] = useState(false);
  const [bottom, setBottom] = useState(0);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const active = open && mobile;
  useBodyScrollLock(active);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const update = () => setBottom(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setBottom(0);
    };
  }, [active]);

  return active ? { bottom } : undefined;
}

export default function DirectMessagesPanel({
  state,
  currentUserId,
  onOpenLogReply,
}: {
  state: DmState;
  currentUserId: number;
  onOpenLogReply: (reply: LogReply) => void;
}) {
  const {
    conversations, unreadCount, loaded, error, refresh,
    activeConversationId, setActiveConversation,
    messages, messagesLoading, messagesError, hasMore, loadOlder,
    sendMessage, startConversation, lookupUser, wsStatus,
  } = state;

  const [newOpen, setNewOpen] = useState(false);
  const [query, setQuery] = useState("");
  const drafts = useRef(new Map<number, string>());

  const active = conversations.find((c) => c.id === activeConversationId) ?? null;
  const mobileStyle = useMobileChat(active !== null);

  useEffect(() => {
    window.scrollTo(0, 0);
    // A closed chat must not silently mark new messages as read.
    return () => setActiveConversation(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = query.trim().toLowerCase();
  const shown = conversations.filter(
    (c) => !q || nameOf(c).toLowerCase().includes(q) || c.other_user.username.toLowerCase().includes(q)
  );

  return (
    <div className="flex h-[calc(100dvh-5rem-3.9rem)] min-h-[26rem] flex-col px-3 py-3 sm:px-6 sm:py-5 lg:h-[calc(100dvh-5rem)]">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col">
        <header className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-black tracking-tight sm:text-3xl">Messages</h1>
            <p className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
              <span className={`h-2 w-2 rounded-full ${wsStatus === "online" ? "bg-[#B4E3BD]" : "bg-gray-600"}`} />
              {wsStatus === "online" ? "Live" : wsStatus === "connecting" ? "Connecting…" : "Offline"}
              {unreadCount > 0 && <span className="text-[#B4E3BD]">· {unreadCount} unread</span>}
            </p>
          </div>
          <button type="button" onClick={() => setNewOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#B4E3BD] px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white">
            <Ico name="plus" size={15} /> New
          </button>
        </header>

        {error && (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-400">
            <span>{error}</span>
            <button type="button" onClick={refresh} className="shrink-0 font-semibold underline underline-offset-4">Try again</button>
          </div>
        )}

        <div className="flex min-h-0 flex-1 overflow-hidden rounded-3xl border border-gray-800 bg-gray-900/40">
          <aside className="flex min-h-0 w-full flex-col lg:w-80 lg:shrink-0 lg:border-e lg:border-gray-800">
            <div className="relative border-b border-gray-800 p-3">
              <span className="pointer-events-none absolute start-6 top-1/2 -translate-y-1/2 text-gray-600">
                <Ico name="search" size={15} />
              </span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search conversations"
                placeholder="Search conversations"
                className="w-full rounded-full border border-gray-800 bg-gray-950 py-2 pe-4 ps-10 text-sm text-white outline-none placeholder:text-gray-600 focus:border-[#B4E3BD]" />
            </div>

            <ul className="coach-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
              {!loaded && !error && <li className="py-10 text-center"><Spinner /></li>}
              {loaded && shown.length === 0 && (
                <li className="px-4 py-10 text-center text-sm text-gray-500">
                  {q ? "No matches." : "No conversations yet. Tap New to start one."}
                </li>
              )}
              {shown.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setActiveConversation(c.id)}
                    aria-current={c.id === activeConversationId}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-start transition ${
                      c.id === activeConversationId ? "bg-[#B4E3BD]/10" : "hover:bg-white/5"
                    }`}>
                    <Avatar name={nameOf(c)} unread={c.unread} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={`truncate text-sm text-white ${c.unread ? "font-bold" : "font-semibold"}`}>{nameOf(c)}</span>
                        {c.last_message_at && <span className="shrink-0 text-[11px] text-gray-600">{listTime(c.last_message_at)}</span>}
                      </span>
                      <span dir="auto" className={`block truncate text-xs ${c.unread ? "text-gray-200" : "text-gray-500"}`}>
                        {c.last_message?.log_reply ? "↩ Log reply · " : ""}
                        {c.last_message?.content ?? "No messages yet"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section
            style={mobileStyle}
            className={
              active
                ? "fixed inset-x-0 bottom-0 top-20 z-40 flex min-h-0 flex-col bg-gray-950 lg:static lg:z-auto lg:flex-1 lg:bg-transparent"
                : "hidden lg:flex lg:flex-1 lg:flex-col"
            }
          >
            {active ? (
              <ChatWindow
                key={active.id}
                conv={active}
                messages={messages.filter((m) => m.conversation_id === active.id)}
                loading={messagesLoading}
                error={messagesError}
                hasMore={hasMore}
                onLoadOlder={loadOlder}
                onSend={sendMessage}
                drafts={drafts.current}
                currentUserId={currentUserId}
                onBack={() => setActiveConversation(null)}
                onOpenLogReply={onOpenLogReply}
                onSeen={refresh}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-gray-500">
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#B4E3BD]/10 text-[#B4E3BD]">
                  <Ico name="chat" size={24} />
                </span>
                <p className="text-sm font-semibold text-gray-300">Select a conversation</p>
                <p className="mt-1 text-xs">Or start a new one.</p>
              </div>
            )}
          </section>
        </div>
      </div>

      <NewConversationModal
        open={newOpen}
        lookupUser={lookupUser}
        onOpen={(id) => { startConversation(id).catch(() => refresh()); }}
        onClose={() => setNewOpen(false)}
      />
    </div>
  );
}

function ChatWindow({
  conv, messages, loading, error, hasMore, onLoadOlder, onSend, drafts, currentUserId, onBack,
  onOpenLogReply, onSeen,
}: {
  conv: DmConversation;
  messages: DmMessage[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  onLoadOlder: () => void;
  onSend: (content: string) => Promise<boolean>;
  drafts: Map<number, string>;
  currentUserId: number;
  onBack: () => void;
  onOpenLogReply: (reply: LogReply) => void;
  onSeen: () => void;
}) {
  const [draft, setDraft] = useState(() => drafts.get(conv.id) ?? "");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const previous = useRef({ first: 0, last: 0, height: 0 });

  // Scrolls only the message list, never the page.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || messages.length === 0) return;
    const first = messages[0].id;
    const last = messages[messages.length - 1];
    const prev = previous.current;
    if (prev.first && first < prev.first) el.scrollTop += el.scrollHeight - prev.height;
    else if (last.id !== prev.last && (atBottom.current || last.sender_id === currentUserId)) {
      el.scrollTop = el.scrollHeight;
    }
    previous.current = { first, last: last.id, height: el.scrollHeight };
  }, [messages, currentUserId]);

  // Stay at the bottom when the keyboard or window changes the height.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Messages that arrived while the tab was hidden become read on return.
  const lastIncoming = [...messages].reverse().find((m) => m.sender_id !== currentUserId)?.id;
  useEffect(() => {
    const markSeen = () => {
      if (document.hidden || !lastIncoming) return;
      api.put(`/messages/conversations/${conv.id}/read`, { last_message_id: lastIncoming })
        .then(onSeen).catch(() => {});
    };
    document.addEventListener("visibilitychange", markSeen);
    return () => document.removeEventListener("visibilitychange", markSeen);
  }, [conv.id, lastIncoming, onSeen]);

  function change(value: string) {
    setDraft(value);
    setFailed(false);
    drafts.set(conv.id, value);
  }

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setFailed(false);
    if (await onSend(text)) change("");
    else setFailed(true);
    setSending(false);
  }

  const lastId = messages[messages.length - 1]?.id;

  return (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b border-gray-800 px-3 py-3 sm:px-4">
        <button type="button" onClick={onBack} aria-label="Back to conversations"
          className="flex h-10 w-10 items-center justify-center rounded-full text-gray-400 hover:bg-white/5 hover:text-white lg:hidden">
          <Ico name="back" size={20} />
        </button>
        <Avatar name={nameOf(conv)} />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white">{nameOf(conv)}</p>
          <p className="truncate text-xs text-gray-500">
            @{conv.other_user.username} · <span className="capitalize">{conv.other_user.role}</span>
          </p>
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          if (el.scrollTop < 60 && hasMore && !loading) onLoadOlder();
        }}
        className="coach-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5"
      >
        {loading && <div className="py-4 text-center"><Spinner /></div>}
        {error && <p className="mb-3 rounded-2xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-400">{error}</p>}
        {!loading && !error && messages.length === 0 && (
          <p className="py-12 text-center text-sm text-gray-500">No messages yet. Say hello 👋</p>
        )}
        {hasMore && !loading && (
          <button type="button" onClick={onLoadOlder} className="w-full py-2 text-xs font-semibold text-gray-500 hover:text-white">
            Load older messages
          </button>
        )}

        {messages.map((m, i) => {
          const mine = m.sender_id === currentUserId;
          const before = messages[i - 1];
          const newDay = !before || dayLabel(before.created_at) !== dayLabel(m.created_at);
          const grouped = !newDay && before?.sender_id === m.sender_id;
          const seen = mine && m.id === lastId && (conv.other_last_read_message_id ?? 0) >= m.id;
          return (
            <div key={m.id}>
              {newDay && (
                <div className="my-4 text-center">
                  <span className="rounded-full border border-gray-800 bg-gray-900 px-3 py-1 text-[11px] font-semibold text-gray-500">
                    {dayLabel(m.created_at)}
                  </span>
                </div>
              )}
              <div className={`flex ${mine ? "justify-end" : "justify-start"} ${grouped ? "mt-1" : "mt-3"}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 [overflow-wrap:anywhere] sm:max-w-[70%] ${
                  mine ? "rounded-ee-md bg-[#B4E3BD] text-black" : "rounded-es-md bg-gray-800 text-gray-100"
                }`}>
                  {m.log_reply && <LogReplyCard reply={m.log_reply} mine={mine} onOpen={onOpenLogReply} />}
                  <p dir="auto" className="text-sm leading-relaxed">{m.content}</p>
                  <p className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${mine ? "text-black/50" : "text-gray-500"}`}>
                    {clock(m.created_at)}
                    {seen && <><Ico name="check" size={12} /> Seen</>}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="shrink-0 border-t border-gray-800 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4">
        {failed && <p role="alert" className="mb-2 text-xs text-red-400">Not sent. Wait a moment and try again.</p>}
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            readOnly={sending}
            dir="auto"
            rows={Math.min(5, draft.split("\n").length)}
            maxLength={2000}
            aria-label="Message"
            placeholder="Type a message…"
            className="min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-gray-800 bg-gray-950 px-4 py-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-[#B4E3BD]"
          />
          <button type="button" onClick={send} disabled={!draft.trim() || sending} aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD] text-black transition hover:bg-white disabled:opacity-40">
            <Ico name="send" />
          </button>
        </div>
        {draft.length > 1900 && <p className="mt-1 text-end text-[11px] text-red-400">{2000 - draft.length} left</p>}
      </div>
    </>
  );
}
'''

EDITS: dict[str, list[tuple[str, str]]] = {}

EDITS["frontend/src/lib/use-direct-messages.ts"] = [
    ("if (sendingRef.current || !activeConversationId) return;",
     "if (sendingRef.current || !activeConversationId) return false;"),
    ('      setSendState("idle");\n    } catch {\n      setSendState("error");',
     '      setSendState("idle");\n      return true;\n    } catch {\n      setSendState("error");'),
    ("    } finally { sendingRef.current = false; }",
     "      return false;\n    } finally { sendingRef.current = false; }"),
    # Don't pile up listeners or reconnect after leaving the dashboard.
    ('    document.addEventListener("visibilitychange", () => {\n'
     '      if (!document.hidden) { refresh(); if (wsRef.current?.readyState !== WebSocket.OPEN) connect(); }\n'
     '    });\n',
     '    const onVisible = () => {\n'
     '      if (!document.hidden) { refresh(); if (wsRef.current?.readyState !== WebSocket.OPEN) connect(); }\n'
     '    };\n'
     '    document.addEventListener("visibilitychange", onVisible);\n'),
    ("      if (wsRef.current) wsRef.current.close();\n",
     '      document.removeEventListener("visibilitychange", onVisible);\n'
     "      if (wsRef.current) { wsRef.current.onclose = null; wsRef.current.close(); wsRef.current = null; }\n"),
]

EDITS["backend/app/schemas/notification.py"] = [
    ("    comment_id: int | None = None\n    is_read: bool",
     "    comment_id: int | None = None\n    actor_id: int | None = None\n    is_read: bool"),
]

EDITS[COMP + "NotificationsPanel.tsx"] = [
    ("  comment_id: number | null;\n", "  comment_id: number | null;\n  actor_id: number | null;\n"),
]

EDITS[COMP + "CycleAthletesModal.tsx"] = [
    ("  currentUserId?: number;\n};",
     "  currentUserId?: number;\n  /** Open straight on this athlete's log (from a notification) */\n"
     "  initialAthleteId?: number | null;\n  initialWorkoutId?: number;\n};"),
    ("cycleName, preferredDay, currentUserId }: Props) {",
     "cycleName, preferredDay, currentUserId, initialAthleteId, initialWorkoutId }: Props) {"),
    ("async (athlete: AthleteInfo) => {", "async (athlete: AthleteInfo, workoutId?: number) => {"),
    ("const preferred = logged.find((d) => d.day_number === preferredDay);",
     "const preferred =\n            logged.find((d) => d.workout_id === workoutId) ??\n"
     "            logged.find((d) => d.day_number === preferredDay);"),
    ("  function handleSelectAthlete(athlete: AthleteInfo) {",
     "  useEffect(() => {\n"
     "    if (!open || !initialAthleteId) return;\n"
     "    let cancelled = false;\n"
     "    api\n"
     "      .get<AthleteInfo[]>(`/cycles/${cycleId}/athletes`)\n"
     "      .then((list) => {\n"
     "        const athlete = list.find((a) => a.id === initialAthleteId);\n"
     "        if (cancelled || !athlete) return; // otherwise the athlete list stays open\n"
     "        setSelected(athlete);\n"
     "        loadLogs(athlete, initialWorkoutId);\n"
     "      })\n"
     "      .catch(() => {}); // the list below shows its own error\n"
     "    return () => {\n"
     "      cancelled = true;\n"
     "    };\n"
     "    // eslint-disable-next-line react-hooks/exhaustive-deps\n"
     "  }, [open, cycleId, initialAthleteId, initialWorkoutId]);\n\n"
     "  function handleSelectAthlete(athlete: AthleteInfo) {"),
]

EDITS["frontend/src/app/[locale]/dashboard/page.tsx"] = [
    ("  const [cycleAthletesModalOpen, setCycleAthletesModalOpen] = useState(false);",
     "  const [cycleAthletesModalOpen, setCycleAthletesModalOpen] = useState(false);\n"
     "  const [logTarget, setLogTarget] = useState<{ athleteId: number; workoutId: number } | null>(null);"),
    ("    if (!n.is_read) notif.markRead(n.id);\n    setFocusComment(null);\n",
     "    if (!n.is_read) notif.markRead(n.id);\n    setFocusComment(null);\n"
     '    if (n.type === "log" && n.workout_id) {\n'
     "      await openLogReply({ workout_id: n.workout_id }, { athleteId: n.actor_id });\n"
     "      return;\n    }\n"),
    ("async function openLogReply(reply: LogReply) {",
     'async function openLogReply(reply: Pick<LogReply, "workout_id">, log?: { athleteId: number | null }) {'),
    ('    goTo("training-cycles");\n    if (cycle.id !== selectedCycleId) {\n'
     "      jumpRef.current = { cycleId: cycle.id, day: target.day_number, athletes: false };",
     "    setLogTarget(log?.athleteId ? { athleteId: log.athleteId, workoutId: reply.workout_id } : null);\n"
     '    goTo("training-cycles");\n    if (cycle.id !== selectedCycleId) {\n'
     "      jumpRef.current = { cycleId: cycle.id, day: target.day_number, athletes: !!log };"),
    ("jumpToDay(cycle, target.day_number, false);", "jumpToDay(cycle, target.day_number, !!log);"),
    ("          onClose={() => setCycleAthletesModalOpen(false)}\n",
     "          onClose={() => { setCycleAthletesModalOpen(false); setLogTarget(null); }}\n"),
    ("          currentUserId={currentUser?.id}\n",
     "          currentUserId={currentUser?.id}\n"
     "          initialAthleteId={logTarget?.athleteId}\n"
     "          initialWorkoutId={logTarget?.workoutId}\n"),
]


def main() -> None:
    root = Path.cwd()
    problems: list[str] = []
    output: dict[str, bytes] = {}

    def read(rel: str) -> tuple[str, bool] | None:
        path = root / rel
        if not path.is_file():
            problems.append(f"{rel}: not found (run from the repo root, after apply_log_reply.py)")
            return None
        raw = path.read_bytes().decode("utf-8")
        return raw.replace("\r\n", "\n"), "\r\n" in raw

    def pack(text: str, crlf: bool) -> bytes:
        return (text.replace("\n", "\r\n") if crlf else text).encode("utf-8")

    panel = read(PANEL)
    if panel:
        if "onOpenLogReply" not in panel[0]:
            problems.append(f"{PANEL}: run apply_log_reply.py first")
        output[PANEL] = pack(PANEL_SOURCE, panel[1])

    for rel, edits in EDITS.items():
        current = read(rel)
        if not current:
            continue
        text, crlf = current
        for old, new in edits:
            found = text.count(old)
            if found != 1:
                problems.append(f"{rel}: expected 1 match, found {found}: {old.strip()[:60]!r}")
                continue
            text = text.replace(old, new)
        output[rel] = pack(text, crlf)

    if problems:
        print("Nothing was changed:")
        for p in problems:
            print("  -", p)
        raise SystemExit(1)

    for rel, data in output.items():
        (root / rel).write_bytes(data)
        print("wrote", rel)
    print("\nDone. Review with: git diff")


if __name__ == "__main__":
    main()
