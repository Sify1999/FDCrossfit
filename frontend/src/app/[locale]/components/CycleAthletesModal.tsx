"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";
import { useBodyScrollLock } from "./useScrollLock";
import { LogReplyBox, type ReplyDrafts } from "./LogReply";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type AthleteInfo = {
  id: number;
  username: string;
  full_name: string | null;
  email: string;
  /** How many days of this cycle the athlete logged */
  log_count?: number;
  last_logged_at?: string | null;
};

type LogMovement = {
  movement_name: string;
  sets?: string;
  reps?: string;
  weight?: string;
  notes?: string;
  repsPerRound?: string[] | null;
  weightPerRound?: string[] | null;
};

type LogSection = {
  section_id: string;
  section_label: string;
  score?: string;
  movements?: LogMovement[];
  rpe?: string;
  effort?: string;
  zone?: string;
  note?: string;
  format?: string | null;
  rounds?: number | null;
};

/** Section metadata of the workout itself (format, score target, ranking). */
type SectionMeta = {
  id: string;
  format?: string | null;
  rounds?: number | null;
  score_type?: string | null;
  ranking_direction?: string | null;
};

type DayLog = {
  day_number: number;
  workout_id: number;
  workout_title: string;
  sections?: SectionMeta[];
  log: { log_data: LogSection[]; updated_at: string | null } | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  cycleId: number;
  cycleName: string;
  /** The day selected on the dashboard — opened first if the athlete logged it. */
  preferredDay?: number;
  currentUserId?: number;
  /** Open straight on this athlete's log (from a notification) */
  initialAthleteId?: number | null;
  initialWorkoutId?: number;
};

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function initials(name: string | null, username: string): string {
  return (name?.trim() || username || "?").slice(0, 2).toUpperCase();
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The log modal stores empty time inputs as ":" or ",:" — treat those as "no score". */
function cleanScore(raw: string | undefined): string {
  if (!raw) return "";
  if (/^[\s:,]*$/.test(raw)) return "";
  return raw
    .split(",")
    .map((part) => (/^\s*:?\s*$/.test(part) ? "—" : part.trim()))
    .join(" · ");
}

function arrow(direction: string | null | undefined): string {
  return direction === "Higher" ? " ↑" : direction === "Lower" ? " ↓" : "";
}

function maxRounds(movements: LogMovement[]): number {
  return movements.reduce((m, mov) => Math.max(m, mov.repsPerRound?.length ?? 0), 0);
}

// ─────────────────────────────────────────────
// Small UI
// ─────────────────────────────────────────────

function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />;
}

function Avatar({ athlete, size = "md" }: { athlete: Pick<AthleteInfo, "full_name" | "username">; size?: "md" | "lg" }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 font-bold text-[#B4E3BD] ${
        size === "lg" ? "h-12 w-12 text-sm" : "h-10 w-10 text-sm"
      }`}
    >
      {initials(athlete.full_name, athlete.username)}
    </span>
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-2xl border border-red-900/50 bg-red-950/20 px-5 py-6 text-center">
      <p className="text-sm text-red-400">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 text-xs font-semibold text-gray-300 underline underline-offset-4 transition hover:text-white"
        >
          Try again
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────

export default function CycleAthletesModal({ open, onClose, cycleId, cycleName, preferredDay, currentUserId, initialAthleteId, initialWorkoutId }: Props) {
  useBodyScrollLock(open);

  // List
  const [athletes, setAthletes] = useState<AthleteInfo[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listLoaded, setListLoaded] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [listRefresh, setListRefresh] = useState(0);

  // Detail
  const [selected, setSelected] = useState<AthleteInfo | null>(null);
  const [dayLogs, setDayLogs] = useState<DayLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  // Which EMOM round is shown, per "day:section"
  const [viewingRound, setViewingRound] = useState<Record<string, number>>({});

  const listReq = useRef(0);
  const logsReq = useRef(0);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const draftsRef = useRef<ReplyDrafts>(new Map());

  // Fresh state every time the modal opens (or the cycle changes).
  useEffect(() => {
    if (!open) return;
    listReq.current++;
    logsReq.current++;
    setSearchQuery("");
    setSelected(null);
    setDayLogs([]);
    setActiveDay(null);
    setViewingRound({});
    setLogsError(null);
    setListLoaded(false);
    setAthletes([]);
  }, [open, cycleId]);

  // Debounced athlete search. Older responses can never overwrite newer ones.
  useEffect(() => {
    if (!open) return;
    const reqId = ++listReq.current;
    setListLoading(true);
    setListError(null);

    const timer = setTimeout(
      () => {
        const q = searchQuery.trim();
        api
          .get<AthleteInfo[]>(`/cycles/${cycleId}/athletes${q ? `?search=${encodeURIComponent(q)}` : ""}`)
          .then((res) => {
            if (reqId !== listReq.current) return;
            setAthletes(res);
            setListLoaded(true);
          })
          .catch((err) => {
            if (reqId !== listReq.current) return;
            setListError(getErrorMessage(err, "Failed to load athletes"));
          })
          .finally(() => {
            if (reqId === listReq.current) setListLoading(false);
          });
      },
      searchQuery.trim() ? 300 : 0
    );

    return () => clearTimeout(timer);
  }, [open, cycleId, searchQuery, listRefresh]);

  const loadLogs = useCallback(
    async (athlete: AthleteInfo, workoutId?: number) => {
      const reqId = ++logsReq.current;
      setLogsLoading(true);
      setLogsError(null);
      setDayLogs([]);
      setActiveDay(null);
      setViewingRound({});
      try {
        const data = await api.get<DayLog[]>(`/cycles/${cycleId}/athletes/${athlete.id}/logs`);
        if (reqId !== logsReq.current) return;
        const logged = data.filter((d) => d.log).sort((a, b) => a.day_number - b.day_number);
        setDayLogs(logged);
        if (logged.length > 0) {
          const preferred =
            logged.find((d) => d.workout_id === workoutId) ??
            logged.find((d) => d.day_number === preferredDay);
          setActiveDay((preferred ?? logged[logged.length - 1]).day_number);
        }
      } catch (err) {
        if (reqId !== logsReq.current) return;
        setLogsError(getErrorMessage(err, "Failed to load this athlete's logs"));
      } finally {
        if (reqId === logsReq.current) setLogsLoading(false);
      }
    },
    [cycleId, preferredDay]
  );

  useEffect(() => {
    if (!open || !initialAthleteId) return;
    let cancelled = false;
    api
      .get<AthleteInfo[]>(`/cycles/${cycleId}/athletes`)
      .then((list) => {
        const athlete = list.find((a) => a.id === initialAthleteId);
        if (cancelled || !athlete) return; // otherwise the athlete list stays open
        setSelected(athlete);
        loadLogs(athlete, initialWorkoutId);
      })
      .catch(() => {}); // the list below shows its own error
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cycleId, initialAthleteId, initialWorkoutId]);

  function handleSelectAthlete(athlete: AthleteInfo) {
    setSelected(athlete);
    loadLogs(athlete);
  }

  function handleBack() {
    logsReq.current++;
    setSelected(null);
    setDayLogs([]);
    setActiveDay(null);
    setLogsError(null);
    setLogsLoading(false);
  }

  // Escape: back to the list first, then close.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (selected) handleBack();
      else onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selected, onClose]);

  // Keep the active day pill visible in the picker.
  useEffect(() => {
    const scroller = pickerRef.current;
    if (!scroller || activeDay === null) return;
    const pill = scroller.querySelector<HTMLElement>(`[data-day="${activeDay}"]`);
    if (!pill) return;
    const left = pill.offsetLeft - (scroller.clientWidth - pill.offsetWidth) / 2;
    scroller.scrollTo({ left, behavior: "smooth" });
  }, [activeDay, dayLogs]);

  const activeLog = useMemo(
    () => dayLogs.find((d) => d.day_number === activeDay) ?? null,
    [dayLogs, activeDay]
  );

  if (!open) return null;

  const detailName = selected ? selected.full_name || selected.username : "";
  const firstLoad = listLoading && !listLoaded;

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={selected ? `${detailName}'s logs` : "Cycle athletes"}
        className="flex h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-gray-900 sm:h-auto sm:max-h-[85vh] sm:rounded-3xl sm:border sm:border-[#B4E3BD]/20"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ───── Header ───── */}
        <div className="flex items-center justify-between gap-3 border-b border-gray-800 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[.25em] text-[#B4E3BD]">
              {selected ? "Workout Logs" : "Coach Tools"}
            </p>
            <h2 className="mt-1 truncate text-lg font-bold text-white">{selected ? detailName : "Athletes"}</h2>
            <p className="truncate text-xs text-gray-500">
              {selected ? `@${selected.username} · ${cycleName}` : cycleName}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {selected && (
              <button
                type="button"
                onClick={handleBack}
                className="rounded-full border border-gray-800 px-4 py-1.5 text-xs font-semibold text-gray-300 transition hover:border-gray-600"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full border border-gray-800 p-2 text-gray-400 transition hover:border-[#B4E3BD] hover:text-[#B4E3BD]"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        {/* ───── Athlete list ───── */}
        {!selected && (
          <>
            <div className="border-b border-gray-800 px-5 py-4">
              <div className="relative">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-600"
                >
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, username or email"
                  aria-label="Search athletes"
                  className="w-full rounded-xl border border-gray-800 bg-gray-950 py-2.5 ps-10 pe-9 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="absolute inset-y-0 end-3 flex items-center text-gray-500/60 transition hover:text-gray-300"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  </button>
                )}
              </div>
            </div>

            <div className="coach-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {firstLoad && (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
                  <Spinner /> Loading athletes…
                </div>
              )}

              {!firstLoad && listError && (
                <ErrorBox message={listError} onRetry={() => setListRefresh((k) => k + 1)} />
              )}

              {!firstLoad && !listError && athletes.length === 0 && (
                <div className="flex flex-col items-center py-14 text-center">
                  <p className="text-sm font-semibold text-gray-300">
                    {searchQuery.trim() ? "No athletes match your search" : "No logs in this cycle yet"}
                  </p>
                  <p className="mt-1 max-w-xs text-xs text-gray-500">
                    {searchQuery.trim()
                      ? "Check the spelling, or try just part of the name."
                      : "Athletes show up here after they log a workout from this cycle."}
                  </p>
                </div>
              )}

              {!firstLoad && !listError && athletes.length > 0 && (
                <div className={`space-y-2 transition-opacity ${listLoading ? "opacity-60" : "opacity-100"}`}>
                  {athletes.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => handleSelectAthlete(a)}
                      className="group flex w-full items-center gap-3.5 rounded-2xl border border-gray-800 bg-gray-950/60 px-4 py-3.5 text-left transition hover:border-[#B4E3BD]/50 hover:bg-gray-900 active:scale-[0.99]"
                    >
                      <Avatar athlete={a} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-white transition-colors group-hover:text-[#B4E3BD]">
                          {a.full_name || a.username}
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          @{a.username}
                          {a.log_count ? ` · ${a.log_count} ${a.log_count === 1 ? "day" : "days"} logged` : ""}
                          {a.last_logged_at ? ` · last ${formatShortDate(a.last_logged_at)}` : ""}
                        </span>
                      </span>
                      <span className="rounded-full border border-gray-800 p-2 text-gray-600 transition-colors group-hover:border-[#B4E3BD]/40 group-hover:text-[#B4E3BD]">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ───── Athlete logs ───── */}
        {selected && (
          <div className="coach-scroll min-h-0 flex-1 overflow-y-auto">
            {logsLoading && (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
                <Spinner /> Loading logs…
              </div>
            )}

            {!logsLoading && logsError && (
              <div className="px-5 py-5">
                <ErrorBox message={logsError} onRetry={() => loadLogs(selected)} />
              </div>
            )}

            {!logsLoading && !logsError && dayLogs.length === 0 && (
              <div className="flex flex-col items-center px-5 py-16 text-center">
                <p className="text-sm font-semibold text-gray-300">No logs found</p>
                <p className="mt-1 max-w-xs text-xs text-gray-500">
                  {detailName} hasn&apos;t logged any workout in this cycle.
                </p>
              </div>
            )}

            {!logsLoading && !logsError && dayLogs.length > 0 && (
              <>
                {/* Day picker */}
                <div className="sticky top-0 z-10 border-b border-gray-800 bg-gray-900 px-5 py-3">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                    Logged days ({dayLogs.length})
                  </p>
                  <div
                    ref={pickerRef}
                    role="group"
                    aria-label="Logged days"
                    className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    {dayLogs.map((d) => {
                      const on = d.day_number === activeDay;
                      return (
                        <button
                          key={d.day_number}
                          type="button"
                          data-day={d.day_number}
                          aria-pressed={on}
                          onClick={() => setActiveDay(d.day_number)}
                          className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/60 ${
                            on
                              ? "border-[#B4E3BD] bg-[#B4E3BD] text-black shadow-sm shadow-[#B4E3BD]/30"
                              : "border-gray-800 bg-gray-950 text-gray-400 hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD]"
                          }`}
                        >
                          Day {d.day_number}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected day */}
                {activeLog && (
                  <div key={activeLog.day_number} className="animate-[fadeIn_0.25s_ease-out] space-y-4 px-5 py-4">
                    <div className="flex items-center gap-3">
                      <Avatar athlete={selected} size="lg" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">
                          Day {activeLog.day_number} · {activeLog.workout_title || "Workout"}
                        </p>
                        {activeLog.log?.updated_at && (
                          <p className="text-xs text-gray-500">Logged {formatDate(activeLog.log.updated_at)}</p>
                        )}
                      </div>
                    </div>

                    {(activeLog.log?.log_data ?? []).length === 0 && (
                      <p className="py-8 text-center text-sm text-gray-500">No data logged for this day.</p>
                    )}

                    {(activeLog.log?.log_data ?? []).map((section, sIdx) => {
                      const meta = activeLog.sections?.find((s) => s.id === section.section_id);
                      const movements = section.movements ?? [];
                      const format = meta?.format || section.format || "";
                      const isEmom = format === "EMOM" || movements.some((m) => (m.repsPerRound?.length ?? 0) > 0);
                      const rounds = isEmom ? meta?.rounds || section.rounds || maxRounds(movements) : 0;
                      const roundKey = `${activeLog.day_number}:${section.section_id}`;
                      const currentRound = Math.min(viewingRound[roundKey] ?? 0, Math.max(rounds - 1, 0));
                      const score = cleanScore(section.score);

                      return (
                        <div
                          key={`${section.section_id}-${sIdx}`}
                          className="rounded-2xl border border-gray-800 bg-gray-950/40 p-4"
                        >
                          <div className="mb-3 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-[#B4E3BD]">
                                {section.section_label || "Section"}
                              </p>
                              {(section.rpe || section.effort || section.zone) && (
                                <div className="mt-1.5 flex flex-wrap gap-2 text-[10px] text-gray-500">
                                  {section.rpe && (
                                    <span className="rounded-md border border-gray-800/60 bg-gray-950/60 px-2 py-0.5">RPE: {section.rpe}{/^([1-9]|10)$/.test(section.rpe) ? "/10" : ""}</span>
                                  )}
                                  {section.effort && (
                                    <span className="rounded-md border border-gray-800/60 bg-gray-950/60 px-2 py-0.5">Effort: {section.effort}</span>
                                  )}
                                  {section.zone && (
                                    <span className="rounded-md border border-gray-800/60 bg-gray-950/60 px-2 py-0.5">Zone: {section.zone}</span>
                                  )}
                                </div>
                              )}
                            </div>
                            {score && (
                              <span className="max-w-[55%] shrink-0 truncate rounded-full border border-[#B4E3BD]/30 bg-[#B4E3BD]/10 px-3 py-1 text-xs font-bold text-[#B4E3BD]">
                                Score: {score}
                                {arrow(meta?.ranking_direction)}
                              </span>
                            )}
                          </div>

                          {format === "AMRAP" && (
                            <div className="mb-3 rounded-lg border border-[#B4E3BD]/10 bg-[#B4E3BD]/5 px-3 py-2">
                              <p className="text-[10px] italic text-gray-500">Reps for the last round</p>
                            </div>
                          )}

                          {/* EMOM round selector */}
                          {isEmom && rounds > 1 && (
                            <div className="mb-3">
                              <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                                Rounds
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {Array.from({ length: rounds }, (_, ri) => (
                                  <button
                                    key={ri}
                                    type="button"
                                    onClick={() => setViewingRound((prev) => ({ ...prev, [roundKey]: ri }))}
                                    className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-all ${
                                      ri === currentRound
                                        ? "scale-110 bg-[#B4E3BD] text-black shadow-sm shadow-[#B4E3BD]/30"
                                        : "border border-gray-700 bg-gray-950 text-gray-400 hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD]"
                                    }`}
                                  >
                                    {ri + 1}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {movements.length === 0 && <p className="text-xs text-gray-600">&mdash;</p>}

                          <div className="space-y-2">
                            {movements.map((mov, i) => {
                              const hasRounds = isEmom && (mov.repsPerRound?.length ?? 0) > 0;
                              const hasValues = !!(mov.sets || mov.reps || mov.weight);
                              return (
                                <div
                                  key={i}
                                  className="rounded-xl border border-gray-800 bg-gray-950/60 px-4 py-3 transition hover:border-gray-700"
                                >
                                  <span className="block text-sm font-semibold text-white">{mov.movement_name}</span>

                                  {hasRounds ? (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-[9px] font-bold text-[#B4E3BD]">
                                        {currentRound + 1}
                                      </span>
                                      <span className="font-semibold text-gray-200">
                                        {mov.repsPerRound?.[currentRound] || "—"} reps
                                      </span>
                                      <span className="text-gray-500">
                                        @ {mov.weightPerRound?.[currentRound] || mov.weight || "—"}
                                      </span>
                                    </div>
                                  ) : hasValues ? (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                                      {mov.sets && (
                                        <span className="rounded-md bg-gray-800/80 px-2 py-0.5 text-gray-400">{mov.sets} sets</span>
                                      )}
                                      {mov.reps && (
                                        <span className="rounded-md bg-gray-800/80 px-2 py-0.5 text-gray-400">{mov.reps} reps</span>
                                      )}
                                      {mov.weight && (
                                        <span className="rounded-md bg-gray-800/80 px-2 py-0.5 text-gray-400">@ {mov.weight}</span>
                                      )}
                                    </div>
                                  ) : (
                                    <p className="mt-1 text-xs text-gray-600">Nothing logged</p>
                                  )}

                                  {mov.notes && (
                                    <p className="mt-2 border-t border-gray-800 pt-2 text-xs italic text-gray-500">
                                      &ldquo;{mov.notes}&rdquo;
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {section.note && (
                            <div className="mt-3 rounded-lg border border-gray-800/60 bg-gray-950/30 px-3 py-2">
                              <p className="mb-0.5 text-[10px] uppercase tracking-wider text-gray-600">Note</p>
                              <p className="whitespace-pre-wrap text-xs italic leading-relaxed text-gray-400">{section.note}</p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {selected && activeLog && !logsLoading && selected.id !== currentUserId && (
          <LogReplyBox
            key={`${selected.id}:${activeLog.workout_id}`}
            workoutId={activeLog.workout_id}
            athleteId={selected.id}
            athleteName={detailName}
            drafts={draftsRef.current}
          />
        )}
      </div>
    </div>
  );
}
