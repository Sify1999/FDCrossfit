"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";
import { useBodyScrollLock } from "./useScrollLock";
import JalaliDatePicker from "./JalaliDatePicker";
import {
  addDaysIso,
  formatJalali,
  formatJalaliFull,
  parseIsoDate,
  todayLocalIso,
} from "@/lib/jalali";

export type AssignCycleOption = {
  id: number;
  name: string;
  day_count: number;
  is_default: boolean;
  start_date?: string | null;
};

export type AssignAthlete = {
  id: number;
  username: string;
  full_name: string | null;
};

type AssignmentInfo = {
  cycle_id: number;
  start_date: string | null;
};

type UserCycleResponse = {
  cycle_ids: number[];
  assignments?: AssignmentInfo[];
};

type Props = {
  open: boolean;
  onClose: () => void;
  athlete: AssignAthlete | null;
  cycles: AssignCycleOption[];
  notify: (kind: "success" | "error", text: string) => void;
};

function StarIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

/**
 * Coach-only modal: assign a cycle to one athlete and choose the calendar
 * date (Iranian/Jalali picker) that day 1 of the cycle falls on.
 */
export default function AssignCycleModal({ open, onClose, athlete, cycles, notify }: Props) {
  useBodyScrollLock(open);

  const todayIso = useMemo(() => todayLocalIso(), []);
  const [assignments, setAssignments] = useState<AssignmentInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Reset and load this athlete's assignments whenever the modal opens.
  useEffect(() => {
    if (!open || !athlete) return;
    let cancelled = false;
    setAssignments(null);
    setLoadError(null);
    setQuery("");
    setSelectedId(cycles.length === 1 ? cycles[0].id : null);
    setStartDate(todayIso);
    setBusy(null);
    setError(null);

    api
      .get<UserCycleResponse>(`/cycle-assignments/user/${athlete.id}`)
      .then((res) => {
        if (cancelled) return;
        const list =
          res.assignments ??
          (res.cycle_ids ?? []).map((cycle_id) => ({ cycle_id, start_date: null }));
        setAssignments(list);
        if (cycles.length === 1) {
          const existing = list.find((a) => a.cycle_id === cycles[0].id);
          if (existing?.start_date) setStartDate(existing.start_date);
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(getErrorMessage(err, "Couldn't load this athlete's cycles."));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, athlete?.id]);

  // Escape closes (never while a request is running).
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busyRef.current) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const sortedCycles = useMemo(
    () => [...cycles].sort((a, b) => Number(b.is_default) - Number(a.is_default) || b.id - a.id),
    [cycles]
  );
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedCycles.filter((c) => !q || c.name.toLowerCase().includes(q));
  }, [sortedCycles, query]);

  const selectedCycle = cycles.find((c) => c.id === selectedId) ?? null;
  const selectedAssignment = assignments?.find((a) => a.cycle_id === selectedId) ?? null;
  const isAlreadyAssigned = !!selectedAssignment;
  const cycleName = (id: number) => cycles.find((c) => c.id === id)?.name ?? `Cycle #${id}`;

  function pickCycle(c: AssignCycleOption) {
    setSelectedId(c.id);
    setError(null);
    const existing = assignments?.find((a) => a.cycle_id === c.id);
    setStartDate(existing?.start_date || todayIso);
  }

  async function save() {
    if (!athlete || !selectedCycle || busy) return;
    if (!parseIsoDate(startDate)) {
      setError("Pick a valid start date.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const res = await api.put<UserCycleResponse>(
        `/cycle-assignments/user/${athlete.id}/${selectedCycle.id}`,
        { start_date: startDate }
      );
      const list =
        res.assignments ??
        (res.cycle_ids ?? []).map((cycle_id) => ({ cycle_id, start_date: null }));
      setAssignments(list);
      const who = athlete.full_name || athlete.username;
      notifyRef.current(
        "success",
        `${isAlreadyAssigned ? "Updated" : "Assigned"} “${selectedCycle.name}” for ${who} — starts ${formatJalaliFull(startDate)}`
      );
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "Could not assign the cycle."));
    } finally {
      setBusy(null);
    }
  }

  async function removeAssignment(cycleId: number) {
    if (!athlete || busy) return;
    setBusy(`rm${cycleId}`);
    setError(null);
    try {
      await api.delete(`/cycle-assignments/user/${athlete.id}/${cycleId}`);
      setAssignments((prev) => (prev ?? []).filter((a) => a.cycle_id !== cycleId));
      notifyRef.current("success", `Removed “${cycleName(cycleId)}” from ${athlete.full_name || athlete.username}`);
    } catch (err) {
      setError(getErrorMessage(err, "Could not remove the cycle."));
    } finally {
      setBusy(null);
    }
  }

  if (!open || !athlete) return null;

  const displayName = athlete.full_name || athlete.username;
  const lastDayIso = selectedCycle
    ? addDaysIso(startDate, Math.max(0, selectedCycle.day_count - 1))
    : "";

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
        aria-label={`Assign a cycle to ${displayName}`}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#B4E3BD]/20 bg-gray-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-gray-800 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[.25em] text-[#B4E3BD]">Coach Tools</p>
            <h2 className="mt-1 truncate text-lg font-bold text-white">Assign cycle</h2>
            <p className="truncate text-xs text-gray-500">
              Give {displayName} a cycle and choose its starting date
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={!!busy}
            aria-label="Close"
            className="shrink-0 rounded-full border border-gray-800 p-2 text-gray-400 transition hover:border-[#B4E3BD] hover:text-[#B4E3BD] disabled:opacity-50"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="coach-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Current assignments */}
          {loadError ? (
            <p className="rounded-xl border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-400">
              {loadError}
            </p>
          ) : assignments === null ? (
            <p className="flex items-center gap-2 text-xs text-gray-500">
              <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Loading {displayName}&apos;s cycles…
            </p>
          ) : assignments.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-gray-400">Currently assigned</p>
              <div className="space-y-1.5">
                {assignments.map((a) => {
                  const removing = busy === `rm${a.cycle_id}`;
                  return (
                    <div
                      key={a.cycle_id}
                      className="flex items-center gap-2 rounded-2xl border border-gray-800 bg-gray-950/60 px-3 py-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-white">
                          {cycleName(a.cycle_id)}
                        </span>
                        <span className="block text-[11px] text-gray-500">
                          {a.start_date
                            ? `Starts ${formatJalaliFull(a.start_date)}`
                            : "Uses the cycle's start date"}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => removeAssignment(a.cycle_id)}
                        disabled={!!busy}
                        aria-label={`Remove ${cycleName(a.cycle_id)} from ${displayName}`}
                        className="shrink-0 rounded-full border border-red-900/50 px-3 py-1 text-[11px] font-semibold text-red-400/90 transition hover:border-red-500/60 hover:bg-red-950/30 disabled:opacity-50"
                      >
                        {removing ? "Removing…" : "Remove"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Cycle picker */}
          <div>
            <p className="mb-2 text-xs font-semibold text-gray-400">Cycle</p>
            {cycles.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-800 px-4 py-8 text-center">
                <p className="text-sm font-semibold text-gray-300">No cycles yet</p>
                <p className="mt-1 text-xs text-gray-500">Create a cycle in Training cycles first.</p>
              </div>
            ) : (
              <>
                {cycles.length > 5 && (
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search cycles"
                    aria-label="Search cycles"
                    className="mb-2 w-full rounded-xl border border-gray-800 bg-gray-950 px-3.5 py-2 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]"
                  />
                )}
                {candidates.length === 0 ? (
                  <p className="rounded-2xl border border-gray-800 px-4 py-5 text-center text-sm text-gray-500">
                    No cycles match your search.
                  </p>
                ) : (
                  <div role="radiogroup" aria-label="Cycle" className="space-y-1.5">
                    {candidates.map((c) => {
                      const on = c.id === selectedId;
                      const assigned = assignments?.some((a) => a.cycle_id === c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          disabled={!!busy}
                          onClick={() => pickCycle(c)}
                          className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition disabled:cursor-wait disabled:opacity-60 ${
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
                              <span className={`truncate text-sm font-semibold ${on ? "text-[#B4E3BD]" : "text-white"}`}>
                                {c.name}
                              </span>
                            </span>
                            <span className="block text-[11px] text-gray-500">
                              {c.day_count} days{assigned ? " · already assigned" : ""}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Start date */}
          <div>
            <p className="mb-2 text-xs font-semibold text-gray-400">
              Starting day of the cycle <span className="font-normal text-gray-600">(day 1)</span>
            </p>
            <JalaliDatePicker value={startDate} onChange={setStartDate} disabled={!!busy} />
            {selectedCycle && (
              <p className="mt-2 rounded-xl border border-[#B4E3BD]/20 bg-[#B4E3BD]/5 px-3 py-2 text-[11px] leading-relaxed text-gray-300">
                Day 1 is <span className="font-semibold text-[#B4E3BD]">{formatJalali(startDate)}</span>
                {" "}and day {selectedCycle.day_count} is{" "}
                <span className="font-semibold text-[#B4E3BD]">{formatJalali(lastDayIso)}</span>.
                {selectedCycle.is_default && " The default cycle uses its own shared start date for everyone."}
              </p>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="border-t border-gray-800 px-5 py-4">
          {error && (
            <p className="mb-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-400">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={!!busy}
              className="rounded-full border border-gray-800 px-5 py-2 text-sm font-semibold text-gray-300 transition hover:border-gray-600 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!selectedCycle || !!busy || !parseIsoDate(startDate)}
              className="inline-flex min-w-[150px] items-center justify-center gap-2 rounded-full bg-[#B4E3BD] px-6 py-2.5 text-sm font-semibold text-black transition-all hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "save" ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-black border-t-transparent" />
                  Saving…
                </>
              ) : isAlreadyAssigned ? (
                "Update start date"
              ) : (
                "Assign cycle"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
