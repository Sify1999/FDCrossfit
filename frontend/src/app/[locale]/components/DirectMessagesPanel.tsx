"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DmConversation, DmMessage } from "@/lib/use-direct-messages";
import { getErrorMessage } from "@/lib/api-client";
import NewConversationModal from "./NewConversationModal";
import type { useDirectMessages } from "@/lib/use-direct-messages";

type DmState = ReturnType<typeof useDirectMessages>;

// ─── Helper components ───────────────────────────────────────────────

const PATHS = {
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  plus: "M12 5v14M5 12h14",
  arrow: "M15 18l-6-6 6-6",
  check: "M20 6 9 17l-5-5",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
};

function Ico({ name, size = 18, stroke = 1.9 }: { name: keyof typeof PATHS; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

function timeAgo(iso: string | null): string {
  if (!iso) return "";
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

function initials(name: string | null | undefined, username: string | null | undefined): string {
  const src = (name?.trim() || username || "").trim();
  return src.slice(0, 2).toUpperCase();
}


// ─── Main panel ──────────────────────────────────────────────────────

export default function DirectMessagesPanel({
  state,
  currentUserId,
}: {
  state: DmState;
  currentUserId: number;
}) {
  const {
    conversations, unreadCount, loaded, error, refresh,
    activeConversationId, setActiveConversation,
    messages, messagesLoading, messagesError, hasMore, loadOlder,
    sendMessage, sendState,
    startConversation, lookupUser,
    wsStatus,
  } = state;

  const [newModalOpen, setNewModalOpen] = useState(false);
  // Mobile: show list or chat
  const [mobileView, setMobileView] = useState<"list" | "chat">("list");

  const handleSelectConversation = useCallback((id: number) => {
    setActiveConversation(id);
    setMobileView("chat");
  }, [setActiveConversation]);

  const handleBack = useCallback(() => {
    setMobileView("list");
  }, []);

  const handleNewConversation = useCallback(async (userId: number) => {
    await startConversation(userId);
    setMobileView("chat");
  }, [startConversation]);

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;

  return (
    <div className="px-5 py-8 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-5xl">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Direct Messages</h1>
            <p className="mt-1 text-sm text-gray-400">
              {unreadCount > 0 ? `${unreadCount} unread conversation${unreadCount !== 1 ? "s" : ""}` : "No unread conversations"}
              {wsStatus === "online" && (
                <span className="ms-2 text-[#B4E3BD]"> &middot; Live</span>
              )}
              {wsStatus === "connecting" && <span className="ms-2 text-yellow-400"> &middot; Connecting…</span>}
              {wsStatus === "offline" && loaded && <span className="ms-2 text-gray-500"> &middot; Offline</span>}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-gray-800 px-3.5 py-2 text-xs font-semibold text-gray-300 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD]"
          >
            <Ico name="plus" size={14} />
            New conversation
          </button>
        </header>


        {error && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-400">
            <span>{error}</span>
            <button type="button" onClick={refresh} className="shrink-0 font-semibold underline underline-offset-4">Try again</button>
          </div>
        )}

        {!loaded && (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-800 bg-gray-900/40 px-6 py-12 text-sm text-gray-500">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />
            Loading conversations…
          </div>
        )}

        {loaded && conversations.length === 0 && !error && (
          <div className="flex flex-col items-center rounded-3xl border border-dashed border-gray-800 bg-gray-900/30 px-6 py-14 text-center">
            <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#B4E3BD]/10 text-[#B4E3BD]">
              <Ico name="chat" size={22} />
            </span>
            <p className="text-sm font-semibold text-gray-200">No conversations yet</p>
            <p className="mt-1 max-w-xs text-sm text-gray-500">
              Click the &ldquo;New conversation&rdquo; button above to start messaging a member or coach.
            </p>
          </div>
        )}

        {loaded && conversations.length > 0 && (
          <div className="lg:grid lg:grid-cols-[340px_1fr] lg:gap-0 lg:rounded-3xl lg:border lg:border-gray-800 lg:overflow-hidden">
            {/* Conversation list — hidden on mobile when chat is active */}
            <div className={`${mobileView === "chat" ? "hidden" : "block"} lg:block border-r border-gray-800`}>
              <ul className="divide-y divide-gray-800 max-h-[calc(100vh-20rem)] overflow-y-auto">
                {conversations.map((conv) => (
                  <ConversationRow
                    key={conv.id}
                    conv={conv}
                    active={conv.id === activeConversationId}
                    currentUserId={currentUserId}
                    onSelect={() => handleSelectConversation(conv.id)}
                  />
                ))}
              </ul>
            </div>

            {/* Chat window — hidden on mobile when list is showing */}
            <div className={`${mobileView === "list" ? "hidden" : "block"} lg:block flex flex-col h-[calc(100vh-20rem)]`}>
              {activeConv ? (
                <ChatWindow
                  conv={activeConv}
                  messages={messages}
                  loading={messagesLoading}
                  error={messagesError}
                  hasMore={hasMore}
                  onLoadOlder={loadOlder}
                  onSend={sendMessage}
                  sendState={sendState}
                  currentUserId={currentUserId}
                  onBack={handleBack}
                />
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-gray-500 p-6 text-center">
                  <div>
                    <p className="text-gray-400 font-semibold">Select a conversation</p>
                    <p className="mt-1 text-gray-600">Choose a conversation from the left or start a new one.</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <NewConversationModal
          open={newModalOpen}
          lookupUser={lookupUser}
          onOpen={handleNewConversation}
          onClose={() => setNewModalOpen(false)}
        />
      </div>
    </div>
  );
}


// ─── Conversation row ────────────────────────────────────────────────

function ConversationRow({
  conv, active, currentUserId, onSelect,
}: {
  conv: DmConversation; active: boolean; currentUserId: number; onSelect: () => void;
}) {
  const peer = conv.other_user;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-start gap-3 px-4 py-3.5 text-start transition ${
        active ? "bg-[#B4E3BD]/10 border-s-2 border-[#B4E3BD]" : "hover:bg-gray-900/60 border-s-2 border-transparent"
      }`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
        active ? "bg-[#B4E3BD]/20 text-[#B4E3BD]" : "bg-gray-800 text-gray-500"
      }`}>
        {initials(peer.full_name, peer.username)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={`truncate text-sm ${conv.unread ? "font-bold text-white" : "font-semibold text-gray-300"}`}>
            {peer.full_name || peer.username}
          </span>
          {conv.last_message_at && (
            <span className="shrink-0 text-[11px] text-gray-600">{timeAgo(conv.last_message_at)}</span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          {conv.last_message ? (
            <span className={`line-clamp-1 text-xs [overflow-wrap:anywhere] ${conv.unread ? "font-semibold text-gray-300" : "text-gray-500"}`}>
              {conv.last_message.content}
            </span>
          ) : (
            <span className="text-xs text-gray-600 italic">No messages yet</span>
          )}
          {conv.unread && <span className="shrink-0 h-2 w-2 rounded-full bg-[#B4E3BD]" />}
        </div>
      </div>
    </button>
  );
}


// ─── Chat window ─────────────────────────────────────────────────────

function ChatWindow({
  conv, messages, loading, error, hasMore, onLoadOlder, onSend, sendState, currentUserId, onBack,
}: {
  conv: DmConversation; messages: DmMessage[]; loading: boolean; error: string | null;
  hasMore: boolean; onLoadOlder: () => void; onSend: (content: string) => Promise<void>;
  sendState: string; currentUserId: number; onBack: () => void;
}) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const autoScroll = useRef(true);

  useEffect(() => {
    if (autoScroll.current) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    autoScroll.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 60 && hasMore && !loading) onLoadOlder();
  }, [hasMore, loading, onLoadOlder]);

  useEffect(() => {
    if (!loading) {
      const el = scrollRef.current;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 150) bottomRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [loading]);

  const handleSend = useCallback(async () => {
    const trimmed = draft.trim();
    if (!trimmed || sendState === "sending") return;
    setDraft("");
    await onSend(trimmed);
  }, [draft, sendState, onSend]);

  const handleKey = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [handleSend]);

  const peer = conv.other_user;
  const otherReadPointer = conv.other_last_read_message_id;


  return (
    <div className="flex flex-col h-full">
      {/* Chat header */}
      <div className="flex items-center gap-3 border-b border-gray-800 px-4 py-3">
        <button type="button" onClick={onBack} className="lg:hidden flex items-center text-gray-400 hover:text-white">
          <Ico name="arrow" size={20} />
        </button>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-sm font-bold text-[#B4E3BD]">
          {initials(peer.full_name, peer.username)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{peer.full_name || peer.username}</p>
          <p className="text-xs text-gray-500 capitalize">@{peer.username} &middot; {peer.role}</p>
        </div>
      </div>

      {/* Messages area */}
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
        {loading && messages.length === 0 && (
          <div className="flex items-center justify-center py-8">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-400">{error}</div>
        )}

        {!loading && messages.length === 0 && !error && (
          <div className="flex flex-col items-center py-12 text-sm text-gray-500">
            <Ico name="chat" size={32} />
            <p className="mt-2 text-gray-400 font-semibold">No messages yet</p>
            <p className="text-gray-600">Send a message to start the conversation.</p>
          </div>
        )}

        {hasMore && (
          <button type="button" onClick={onLoadOlder} disabled={loading}
            className="w-full py-2 text-xs font-semibold text-gray-500 hover:text-gray-300 transition">
            {loading ? "Loading…" : "Load older messages"}
          </button>
        )}

        {messages.map((msg) => {
          const isMine = msg.sender_id === currentUserId;
          const isLast = messages[messages.length - 1]?.id === msg.id;
          return (
            <div key={msg.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[75%] rounded-2xl px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere] ${
                isMine ? "bg-[#B4E3BD] text-black rounded-br-md" : "bg-gray-800 text-gray-100 rounded-bl-md"
              }`}>
                <p className="text-sm leading-relaxed">{msg.content}</p>
                <div className={`mt-1 flex items-center justify-end gap-1 ${
                  isMine ? "text-[10px] text-black/50" : "text-[10px] text-gray-500"
                }`}>
                  <span>{timeAgo(msg.created_at)}</span>
                  {isMine && isLast && otherReadPointer && msg.id <= otherReadPointer && (
                    <span className="flex items-center gap-0.5">
                      <Ico name="check" size={12} stroke={2.5} />
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-gray-800 px-4 py-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Type a message…"
            rows={1}
            maxLength={2000}
            className="min-h-[40px] max-h-[120px] flex-1 resize-none rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-sm text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!draft.trim() || sendState === "sending"}
            className="shrink-0 flex h-10 w-10 items-center justify-center rounded-xl bg-[#B4E3BD] text-black transition hover:bg-[#a0d3b0] disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="Send message"
          >
            {sendState === "sending" ? (
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" />
            ) : (
              <Ico name="send" size={18} stroke={2.5} />
            )}
          </button>
        </div>
        {draft.length > 1900 && (
          <p className="mt-1 text-right text-[11px] text-red-400">{2000 - draft.length} characters remaining</p>
        )}
      </div>
    </div>
  );
}
