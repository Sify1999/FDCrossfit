"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "./api-client";

// ─── Types ───────────────────────────────────────────────────────────

export type DmUser = {
  id: number;
  username: string;
  full_name: string | null;
  role: "member" | "coach" | "admin";
};

export type DmMessage = {
  id: number;
  conversation_id: number;
  sender_id: number;
  content: string;
  created_at: string;
  log_reply?: {
    workout_id: number;
    cycle_id: number;
    cycle_name: string;
    day_number: number;
    coach_name: string;
  } | null;
};

export type DmConversation = {
  id: number;
  other_user: DmUser;
  last_message: DmMessage | null;
  last_message_at: string | null;
  unread: boolean;
  last_read_message_id: number | null;
  other_last_read_message_id: number | null;
};

type ConversationListResponse = {
  items: DmConversation[];
  unread_count: number;
};

type MessagePageResponse = {
  items: DmMessage[];
  has_more: boolean;
};

type WsFrame =
  | { type: "ready"; user_id: number }
  | { type: "error"; code: string }
  | { type: "pong" }
  | { type: "message_new"; message: DmMessage; conversation_id: number }
  | { type: "conversation_read"; conversation_id: number; reader_id: number; last_read_message_id: number }
  | { type: "unread_count"; unread_count: number };

const WS_BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/^http/, "ws") ?? "ws://localhost:8000";
const POLL_MS = 30_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

// ─── Hook ────────────────────────────────────────────────────────────

export function useDirectMessages(enabled: boolean, currentUserId: number | null) {
  const [conversations, setConversations] = useState<DmConversation[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeConversationId, _setActive] = useState<number | null>(null);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [sendState, setSendState] = useState<"idle" | "sending" | "error">("idle");
  const [wsStatus, setWsStatus] = useState<"connecting" | "online" | "offline">("offline");

  const version = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttempt = useRef(0);
  const activeRef = useRef<number | null>(null);
  const knownMessageIds = useRef<Set<number>>(new Set());
  const sendingRef = useRef(false);

  function setActiveConversation(id: number | null) {
    _setActive(id);
    activeRef.current = id;
    if (id === null) {
      setMessages([]);
      setHasMore(false);
    }
  }


  // ─── REST refresh ──────────────────────────────────────────────────

  const refresh = useCallback(async () => {
    const v = version.current;
    try {
      const res = await api.get<ConversationListResponse>("/messages/conversations");
      if (v !== version.current) return;
      setConversations(res.items);
      setUnreadCount(res.unread_count);
      setError(null);
      setLoaded(true);
    } catch (err) {
      if (v !== version.current) return;
      setError(getErrorMessage(err, "Could not load conversations."));
    }
  }, []);

  // ─── WS connect ────────────────────────────────────────────────────

  const connect = useCallback(async () => {
    if (!enabled || !currentUserId) return;
    setWsStatus("connecting");

    try {
      const token = localStorage.getItem("access_token");
      if (!token) { setWsStatus("offline"); return; }

      const ws = new WebSocket(`${WS_BASE}/api/messages/ws`);
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => { ws.close(); reject(new Error("timeout")); }, 10_000);
        ws.onopen = () => { ws.send(JSON.stringify({ type: "auth", token })); };
        ws.onmessage = (event) => {
          try {
            const frame: WsFrame = JSON.parse(event.data);
            if (frame.type === "ready") { clearTimeout(timeout); setWsStatus("online"); reconnectAttempt.current = 0; resolve(); }
            else if (frame.type === "error") { clearTimeout(timeout); ws.close(); reject(new Error(frame.code)); }
          } catch { /* ignore */ }
        };
        ws.onerror = () => { clearTimeout(timeout); reject(new Error("ws failed")); };
        ws.onclose = () => { clearTimeout(timeout); };
      });

      wsRef.current = ws;
      ws.onmessage = (event) => {
        try { const frame: WsFrame = JSON.parse(event.data); handleFrame(frame); } catch { /* ignore */ }
      };
      ws.onclose = () => { setWsStatus("offline"); wsRef.current = null; scheduleReconnect(); };
      ws.onerror = () => { ws.close(); };
    } catch {
      setWsStatus("offline"); wsRef.current = null; scheduleReconnect();
    }
  }, [enabled, currentUserId]);

  function scheduleReconnect() {
    if (!enabled) return;
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, reconnectAttempt.current), RECONNECT_MAX_MS) + Math.random() * 1000;
    reconnectAttempt.current++;
    reconnectTimer.current = setTimeout(connect, delay);
  }


  const handleFrame = useCallback((frame: WsFrame) => {
    if (frame.type === "message_new") {
      const { message, conversation_id } = frame;
      if (knownMessageIds.current.has(message.id)) return;
      knownMessageIds.current.add(message.id);

      setConversations((prev) => {
        const existing = prev.find((c) => c.id === conversation_id);
        if (existing) {
          const updated = { ...existing, last_message: message, last_message_at: message.created_at, unread: message.sender_id !== currentUserId && conversation_id !== activeRef.current };
          return [updated, ...prev.filter((c) => c.id !== conversation_id)];
        }
        setTimeout(refresh, 0);
        return prev;
      });

      if (activeRef.current === conversation_id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === message.id)) return prev;
          return [...prev, message];
        });
        if (message.sender_id !== currentUserId && document.visibilityState !== "hidden") {
          api.put(`/messages/conversations/${conversation_id}/read`, { last_message_id: message.id }).catch(() => {});
        }
      }

      if (message.sender_id !== currentUserId) {
        setUnreadCount((prev) => prev + (activeRef.current === conversation_id ? 0 : 1));
      }
    } else if (frame.type === "conversation_read") {
      setConversations((prev) => prev.map((c) => c.id === frame.conversation_id ? { ...c, other_last_read_message_id: frame.last_read_message_id } : c));
    } else if (frame.type === "unread_count") {
      setUnreadCount(frame.unread_count);
    }
  }, [currentUserId]);

  // ─── Lifecycle ─────────────────────────────────────────────────────

  useEffect(() => {
    if (!enabled) return;
    refresh();
    connect();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) { refresh(); if (wsRef.current?.readyState !== WebSocket.OPEN) connect(); }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (wsRef.current) { wsRef.current.onclose = null; wsRef.current.close(); wsRef.current = null; }
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    };
  }, [enabled, connect, refresh]);

  // ─── Active conversation ───────────────────────────────────────────

  useEffect(() => {
    if (activeConversationId === null) return;
    setMessages([]);
    setMessagesLoading(true);
    setMessagesError(null);
    knownMessageIds.current = new Set();
    const v = version.current;
    api.get<MessagePageResponse>(`/messages/conversations/${activeConversationId}/messages?limit=50`)
      .then((res) => {
        if (v !== version.current || activeRef.current !== activeConversationId) return;
        setMessages(res.items);
        setHasMore(res.has_more);
        res.items.forEach((m) => knownMessageIds.current.add(m.id));
        setMessagesLoading(false);
        if (res.items.length > 0) {
          const lastId = res.items[res.items.length - 1].id;
          api.put(`/messages/conversations/${activeConversationId}/read`, { last_message_id: lastId }).catch(() => {});
          setConversations((prev) => prev.map((c) => c.id === activeConversationId ? { ...c, unread: false } : c));
        }
      })
      .catch((err) => {
        if (v !== version.current) return;
        setMessagesError(getErrorMessage(err, "Could not load messages."));
        setMessagesLoading(false);
      });
  }, [activeConversationId]);

  const loadOlder = useCallback(async () => {
    if (!hasMore || messages.length === 0 || messagesLoading || !activeConversationId) return;
    const beforeId = messages[0].id;
    setMessagesLoading(true);
    const v = version.current;
    try {
      const res = await api.get<MessagePageResponse>(`/messages/conversations/${activeConversationId}/messages?before_id=${beforeId}&limit=50`);
      if (v !== version.current) return;
      setMessages((prev) => [...res.items, ...prev]);
      setHasMore(res.has_more);
      res.items.forEach((m) => knownMessageIds.current.add(m.id));
    } catch (err) {
      if (v !== version.current) return;
      setMessagesError(getErrorMessage(err, "Could not load older messages."));
    } finally {
      if (v === version.current) setMessagesLoading(false);
    }
  }, [activeConversationId, hasMore, messages, messagesLoading]);


  // ─── Sending ───────────────────────────────────────────────────────

  const sendMessage = useCallback(async (content: string) => {
    if (sendingRef.current || !activeConversationId) return false;
    sendingRef.current = true;
    setSendState("sending");
    try {
      const msg = await api.post<DmMessage>(`/messages/conversations/${activeConversationId}/messages`, { content });
      knownMessageIds.current.add(msg.id);
      // Guard against the WS race: the server broadcasts `message_new` to both
      // participants (including the sender). If the WS event arrives before the
      // POST response, handleFrame already added the message. Check for it.
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      // Same guard for the conversation-list update: the WS handler may have
      // already moved this conversation to the top. Use the same sort-and-replace
      // pattern so ordering stays consistent regardless of which arrived first.
      setConversations((prev) => {
        const existing = prev.find((c) => c.id === activeConversationId);
        if (!existing) return prev;
        const updated = { ...existing, last_message: msg, last_message_at: msg.created_at, unread: false };
        return [updated, ...prev.filter((c) => c.id !== activeConversationId)];
      });
      setSendState("idle");
      return true;
    } catch {
      setSendState("error");
      setTimeout(() => setSendState("idle"), 2000);
      return false;
    } finally { sendingRef.current = false; }
  }, [activeConversationId]);

  // ─── New conversation ──────────────────────────────────────────────

  const startConversation = useCallback(async (userId: number) => {
    const res = await api.post<DmConversation>("/messages/conversations", { user_id: userId });
    setConversations((prev) => prev.some((c) => c.id === res.id) ? prev : [res, ...prev]);
    setActiveConversation(res.id);
    return { conversation: res };
  }, []);

  const lookupUser = useCallback(async (idOrUsername: string): Promise<DmUser | null> => {
    try { return await api.get<DmUser>(`/users/lookup?identifier=${encodeURIComponent(idOrUsername)}`); }
    catch { return null; }
  }, []);

  return {
    conversations, unreadCount, loaded, error, refresh,
    activeConversationId, setActiveConversation,
    messages, messagesLoading, messagesError, hasMore, loadOlder,
    sendMessage, sendState,
    startConversation, lookupUser,
    wsStatus,
  };
}