"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";
import { useBodyScrollLock } from "./useScrollLock";

const MAX_CYCLE_DAYS = 999;

export type AppendableCycle = {
  id: number;
  name: string;
  day_count: number;
  is_default: boolean;
};

export type AppendResult = {
  cycle: AppendableCycle & { created_at: string; updated_at: string };
  copied_workouts: number;
  first_new_day: number;
  last_new_day: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  /** The cycle that receives the days */
  target: AppendableCycle;
  /** Every cycle (the target itself is filtered out here) */
  cycles: AppendableCycle[];
  onDone: (result: AppendResult, sourceName: string) => void | Promise<void>;
};

function StarIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

export default function AppendCycleModal({ open, onClose, target, cycles, onDone }: Props) {
  useBodyScrollLock(open);

  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The parent re-renders while the request runs; always call its latest handler.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // Fresh state every time the modal opens (or the target changes).
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedId(null);
    setBusy(false);
    setError(null);
  }, [open, target.id]);

  // Escape closes (but never while the request is running).
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cycles
      .filter((c) => c.id !== target.id)
      .filter((c) => !q || c.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.is_default) - Number(a.is_default) || b.id - a.id);
  }, [cycles, target.id, query]);

  const otherCount = cycles.filter((c) => c.id !== target.id).length;
  const selected = cycles.find((c) => c.id === selectedId && c.id !== target.id) ?? null;

  const firstNew = target.day_count + 1;
  const lastNew = selected ? target.day_count + selected.day_count : 0;

  async function submit() {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<AppendResult>(`/cycles/${target.id}/append/${selected.id}`);
      await onDoneRef.current(res, selected.name);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "Could not append the cycle."));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Append a cycle to ${target.name}`}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#B4E3BD]/20 bg-gray-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-gray-800 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[.25em] text-[#B4E3BD]">Coach Tools</p>
            <h2 className="mt-1 truncate text-lg font-bold text-white">Append a cycle</h2>
            <p className="truncate text-xs text-gray-500">
              Add another cycle to the end of “{target.name}” ({target.day_count} days)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="shrink-0 rounded-full border border-gray-800 p-2 text-gray-400 transition hover:border-[#B4E3BD] hover:text-[#B4E3BD] disabled:opacity-50"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Search (only worth showing with a longer list) */}
        {otherCount > 5 && (
          <div className="border-b border-gray-800 px-5 py-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cycles"
              aria-label="Search cycles"
              className="w-full rounded-xl border border-gray-800 bg-gray-950 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]"
            />
          </div>
        )}

        {/* List */}
        <div className="coach-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {otherCount === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-semibold text-gray-300">No other cycles yet</p>
              <p className="mt-1 text-xs text-gray-500">Create another cycle first, then you can append it here.</p>
            </div>
          ) : candidates.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-500">No cycles match your search.</p>
          ) : (
            <div role="radiogroup" aria-label="Cycle to append" className="space-y-2">
              {candidates.map((c) => {
                const on = c.id === selectedId;
                const tooLong = target.day_count + c.day_count > MAX_CYCLE_DAYS;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={tooLong || busy}
                    onClick={() => {
                      setSelectedId(c.id);
                      setError(null);
                    }}
                    className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      on
                        ? "border-[#B4E3BD] bg-[#B4E3BD]/10"
                        : "border-gray-800 bg-gray-950/60 hover:border-[#B4E3BD]/50 hover:bg-gray-900"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        on ? "border-[#B4E3BD] bg-[#B4E3BD] text-black" : "border-gray-700"
                      }`}
                    >
                      {on && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        {c.is_default && (
                          <span className="text-[#B4E3BD]">
                            <StarIcon />
                          </span>
                        )}
                        <span className={`truncate text-sm font-semibold ${on ? "text-[#B4E3BD]" : "text-white"}`}>{c.name}</span>
                      </span>
                      <span className="block text-xs text-gray-500">
                        {tooLong
                          ? `Too long — would pass ${MAX_CYCLE_DAYS} days`
                          : `${c.day_count} days → days ${firstNew}–${target.day_count + c.day_count}`}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Summary + actions */}
        <div className="border-t border-gray-800 px-5 py-4">
          {selected && (
            <div className="mb-3 rounded-2xl border border-[#B4E3BD]/20 bg-[#B4E3BD]/5 px-4 py-3 text-xs leading-relaxed text-gray-300">
              <span className="font-semibold text-white">“{selected.name}”</span> is copied to days{" "}
              <span className="font-semibold text-[#B4E3BD]">
                {firstNew}–{lastNew}
              </span>{" "}
              of <span className="font-semibold text-white">“{target.name}”</span>, which grows from {target.day_count} to{" "}
              {lastNew} days. “{selected.name}” itself isn&apos;t changed, and logs and comments are not copied.
            </div>
          )}

          {error && (
            <p className="mb-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-400">{error}</p>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-full border border-gray-800 px-5 py-2 text-sm font-semibold text-gray-300 transition hover:border-gray-600 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!selected || busy}
              className="inline-flex min-w-[130px] items-center justify-center gap-2 rounded-full bg-[#B4E3BD] px-6 py-2.5 text-sm font-semibold text-black transition-all hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-black border-t-transparent" />
                  Appending…
                </>
              ) : (
                "Append cycle"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
