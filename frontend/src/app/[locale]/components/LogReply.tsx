"use client";

import { useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";

export type LogReply = {
  workout_id: number;
  cycle_id: number;
  cycle_name: string;
  day_number: number;
  coach_name: string;
};

/** The quoted "which result" block shown inside a chat bubble. */
export function LogReplyCard({
  reply,
  mine,
  onOpen,
}: {
  reply: LogReply;
  mine: boolean;
  onOpen: (reply: LogReply) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(reply)}
      className={`mb-2 block w-full rounded-xl border-s-[3px] px-3 py-2 text-start transition focus-visible:outline-none focus-visible:ring-2 ${
        mine
          ? "border-black/40 bg-black/10 hover:bg-black/15 focus-visible:ring-black/40"
          : "border-[#B4E3BD] bg-[#B4E3BD]/10 hover:bg-[#B4E3BD]/15 focus-visible:ring-[#B4E3BD]/60"
      }`}
    >
      <span className={`block text-xs font-semibold leading-5 ${mine ? "text-black/80" : "text-[#B4E3BD]"}`}>
        {mine ? "You replied to their result" : <><bdi>{reply.coach_name}</bdi> replied to your result</>}
        {" "}on Day {reply.day_number} in <bdi>{reply.cycle_name}</bdi>
      </span>
      <span className={`mt-0.5 block text-[10px] ${mine ? "text-black/50" : "text-gray-500"}`}>
        View workout ›
      </span>
    </button>
  );
}

export type ReplyDrafts = Map<string, string>;

/** Coach's message box pinned under an athlete's log. */
export function LogReplyBox({
  workoutId,
  athleteId,
  athleteName,
  drafts,
}: {
  workoutId: number;
  athleteId: number;
  athleteName: string;
  /** Keeps unsent text when the coach switches day or athlete */
  drafts: ReplyDrafts;
}) {
  const key = `${athleteId}:${workoutId}`;
  const [text, setText] = useState(() => drafts.get(key) ?? "");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  function change(value: string) {
    setText(value);
    drafts.set(key, value);
    setError(null);
    if (state === "sent") setState("idle");
  }

  async function send() {
    const content = text.trim();
    if (!content || state === "sending") return;
    setState("sending");
    setError(null);
    drafts.delete(key);
    try {
      await api.post(`/log-replies/${workoutId}/athletes/${athleteId}`, { content });
      setText("");
      setState("sent");
    } catch (err) {
      drafts.set(key, text);
      setError(getErrorMessage(err, "Your message was not sent. Try again."));
      setState("idle");
    }
  }

  return (
    <div className="border-t border-gray-800 bg-gray-900 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            // Don't let Escape close the whole log while typing.
            if (e.key === "Escape") {
              e.nativeEvent.stopImmediatePropagation();
              e.currentTarget.blur();
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          readOnly={state === "sending"}
          dir="auto"
          rows={2}
          maxLength={2000}
          aria-label={`Reply to ${athleteName}`}
          placeholder={`Reply to ${athleteName}…`}
          className="min-w-0 flex-1 resize-none rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]"
        />
        <button
          type="button"
          onClick={send}
          disabled={!text.trim() || state === "sending"}
          className="h-10 shrink-0 rounded-full bg-[#B4E3BD] px-5 text-sm font-semibold text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {state === "sending" ? "Sending…" : "Send"}
        </button>
      </div>
      <p aria-live="polite" className={`mt-1 min-h-4 text-xs ${error ? "text-red-400" : "text-[#B4E3BD]"}`}>
        {error ?? (state === "sent" ? "Sent to their direct messages ✓" : "")}
      </p>
    </div>
  );
}
