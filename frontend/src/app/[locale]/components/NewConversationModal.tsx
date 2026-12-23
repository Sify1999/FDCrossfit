"use client";

import { useCallback, useRef, useState } from "react";
import { useBodyScrollLock } from "./useScrollLock";
import type { DmUser } from "@/lib/use-direct-messages";
import { getErrorMessage } from "@/lib/api-client";

export default function NewConversationModal({
  open,
  lookupUser,
  onOpen,
  onClose,
}: {
  open: boolean;
  lookupUser: (idOrUsername: string) => Promise<DmUser | null>;
  onOpen: (userId: number) => void;
  onClose: () => void;
}) {
  useBodyScrollLock(open);
  const [input, setInput] = useState("");
  const [found, setFound] = useState<DmUser | null>(null);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSearch = useCallback(async () => {
    const q = input.trim();
    if (!q) return;
    setLooking(true);
    setError(null);
    setFound(null);
    try {
      const user = await lookupUser(q);
      if (!user) {
        setError("No user found with that ID or username.");
      } else {
        setFound(user);
      }
    } catch (err) {
      setError(getErrorMessage(err, "Could not look up user."));
    } finally {
      setLooking(false);
    }
  }, [input, lookupUser]);

  const handleOpen = useCallback(() => {
    if (!found) return;
    onOpen(found.id);
    handleClose();
  }, [found, onOpen]);

  const handleClose = useCallback(() => {
    setInput("");
    setFound(null);
    setError(null);
    onClose();
  }, [onClose]);

  const handleKey = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (found) handleOpen();
      else handleSearch();
    }
    if (e.key === "Escape") handleClose();
  }, [found, handleOpen, handleSearch, handleClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={handleClose}>
      <div className="mx-4 w-full max-w-sm rounded-3xl border border-gray-800 bg-gray-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} onKeyDown={handleKey}>
        <p className="text-lg font-bold text-white">New conversation</p>
        <p className="mt-1 text-sm text-gray-400">Enter the user ID or username of the person you want to message.</p>

        <div className="mt-4 flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => { setInput(e.target.value); setFound(null); setError(null); }}
            placeholder="ID or username"
            autoFocus
            className="w-full rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-sm text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
          />
          <button
            type="button"
            onClick={handleSearch}
            disabled={!input.trim() || looking}
            className="shrink-0 rounded-xl bg-[#B4E3BD] px-4 py-2.5 text-sm font-bold text-black transition hover:bg-[#a0d3b0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {looking ? <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" /> : "Find"}
          </button>
        </div>

        {error && <p className="mt-3 text-sm text-red-400" role="alert">{error}</p>}

        {found && (
          <div className="mt-4 rounded-2xl border border-[#B4E3BD]/30 bg-[#B4E3BD]/5 p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-sm font-bold text-[#B4E3BD]">
                {(found.full_name || found.username).slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{found.full_name || found.username}</p>
                <p className="text-xs text-gray-400">@{found.username} &middot; <span className="capitalize">{found.role}</span></p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpen}
              autoFocus
              className="mt-4 w-full rounded-xl bg-[#B4E3BD] py-2.5 text-sm font-bold text-black transition hover:bg-[#a0d3b0]"
            >
              Open conversation
            </button>
          </div>
        )}

        <button type="button" onClick={handleClose} className="mt-4 w-full text-center text-sm text-gray-500 transition hover:text-gray-300">
          Cancel
        </button>
      </div>
    </div>
  );
}
