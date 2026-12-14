"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";
import { useBodyScrollLock } from "./useScrollLock";

export type MovementDefForLog = {
  movement_name: string;
  prescribed_reps: string;
  prescribed_unit: string;
  prescribed_weight: string | null;
  /** Hides the "Sets" input (set rows and conditioning movements) */
  hideSets?: boolean;
};

export type SectionForLog = {
  id: string;
  label: string;
  movements: MovementDefForLog[];
  scoreType: string;
  ranking_direction: string;
  format: string;
  rounds?: number;
  timeCapMinutes?: number;
  rpe?: string;
  effort?: string;
  zone?: string;
};

type LogMovement = {
  movement_name: string;
  sets: string;
  reps: string;
  weight: string;
  notes?: string;
  repsPerRound?: string[] | null;
  weightPerRound?: string[] | null;
};

type LogSection = {
  section_id: string;
  section_label: string;
  score: string;
  movements: LogMovement[];
  rpe: string;
  effort: string;
  zone: string;
  note: string;
  format?: string;
  rounds?: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  workoutDate?: string;
  workoutId?: number;
  sections: SectionForLog[];
};

const INPUT =
  "w-full min-w-0 rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-center text-base text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]";

const UNIT_LABELS: Record<string, string> = {
  reps: "Reps", cal: "Calories", m: "Meters", sec: "Seconds", watts: "Watts", rpm: "RPM", pace: "Pace",
};

const SCORE_LABELS: Record<string, string> = {
  rounds: "Rounds completed", reps: "Total reps", cal: "Calories", meters: "Meters",
};

const isMax = (v: string) => /^(x|max)$/i.test(v.trim());
const digits = (v: string, max = 3) => v.replace(/\D/g, "").slice(0, max);
const roundsOf = (s: SectionForLog) => (s.format === "EMOM" ? s.rounds ?? 0 : 0);
const resize = (saved: string[] | null | undefined, n: number, fill: string) =>
  Array.from({ length: n }, (_, i) => saved?.[i] ?? fill);

/** Builds the form. Saved values win; repeated movement names are matched in order. */
function buildLog(defs: SectionForLog[], saved: LogSection[]): LogSection[] {
  return defs.map((def) => {
    const old = saved.find((s) => s.section_id === def.id);
    const rounds = roundsOf(def);
    const seen: Record<string, number> = {};
    return {
      section_id: def.id,
      section_label: def.label,
      score: old?.score ?? "",
      rpe: old?.rpe ?? "",
      effort: old?.effort ?? "",
      zone: old?.zone ?? "",
      note: old?.note ?? "",
      format: def.format,
      rounds: def.rounds,
      movements: def.movements.map((m) => {
        const n = (seen[m.movement_name] = (seen[m.movement_name] ?? -1) + 1);
        const prev = old?.movements.filter((x) => x.movement_name === m.movement_name)[n];
        const planned = isMax(m.prescribed_reps) ? "" : m.prescribed_reps;
        const reps = prev?.reps ?? planned;
        const weight = prev?.weight ?? "";
        return {
          movement_name: m.movement_name,
          sets: prev?.sets ?? "",
          reps,
          weight,
          notes: prev?.notes ?? "",
          repsPerRound: rounds ? resize(prev?.repsPerRound, rounds, planned) : undefined,
          weightPerRound: rounds ? resize(prev?.weightPerRound, rounds, weight) : undefined,
        };
      }),
    };
  });
}

/** "5:" -> "5:00", ":" -> "" */
function cleanTime(t: string) {
  const [m = "", s = ""] = t.split(":");
  return m || s ? `${m || "0"}:${s.padStart(2, "0")}` : "";
}

function cleanScore(score: string, type: string) {
  if (type !== "time") return score.trim();
  const parts = score.split(",").map(cleanTime);
  return parts.some(Boolean) ? parts.join(",") : "";
}

function TimeBoxes({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [m = "", s = ""] = value.split(":");
  return (
    <div className="flex items-end gap-2">
      <label className="w-24 text-xs text-gray-500">
        Minutes
        <input className={INPUT} inputMode="numeric" placeholder="e.g. 8" aria-label={`${label} minutes`}
          value={m} onChange={(e) => onChange(`${digits(e.target.value)}:${s}`)} />
      </label>
      <span className="pb-2.5 font-bold text-gray-500">:</span>
      <label className="w-24 text-xs text-gray-500">
        Seconds
        <input className={INPUT} inputMode="numeric" placeholder="e.g. 45" aria-label={`${label} seconds`}
          value={s}
          onChange={(e) => {
            const v = digits(e.target.value, 2);
            onChange(`${m}:${Number(v) > 59 ? "59" : v}`);
          }} />
      </label>
    </div>
  );
}

export default function LogWorkoutModal({ open, onClose, workoutDate, workoutId, sections }: Props) {
  useBodyScrollLock(open);
  const [log, setLog] = useState<LogSection[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [round, setRound] = useState<Record<string, number>>({});

  // A ref, so a dashboard re-render (new array) never reloads and erases typing.
  const defsRef = useRef(sections);
  defsRef.current = sections;
  const request = useRef(0);

  const url = workoutId
    ? `/workout-logs/mine/${workoutId}`
    : workoutDate ? `/workouts/${workoutDate}/logs/mine` : null;

  const load = useCallback(async () => {
    if (!url) return;
    const id = ++request.current;
    setStatus("loading");
    setError(null);
    setDirty(false);
    setConfirmClose(false);
    setRound({});
    setExpanded(defsRef.current.slice(0, 1).map((s) => s.id));
    try {
      const res = await api.get<{ log_data: LogSection[] }>(url);
      if (id !== request.current) return;
      setLog(buildLog(defsRef.current, res.log_data ?? []));
      setStatus("ready");
    } catch (err) {
      if (id !== request.current) return;
      // Never show a blank form here: saving it would overwrite the real log.
      setError(getErrorMessage(err, "Check your connection and try again."));
      setStatus("failed");
    }
  }, [url]);

  useEffect(() => {
    if (open) load();
    return () => { request.current++; };
  }, [open, load]);

  const requestClose = useCallback(() => {
    if (saving) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  }, [saving, dirty, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && requestClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, requestClose]);

  function patchSection(i: number, patch: Partial<LogSection>) {
    setDirty(true);
    setLog((prev) => prev.map((s, x) => (x === i ? { ...s, ...patch } : s)));
  }

  function patchMovement(i: number, j: number, patch: Partial<LogMovement>) {
    patchSection(i, { movements: log[i].movements.map((m, x) => (x === j ? { ...m, ...patch } : m)) });
  }

  async function save() {
    if (!url) return;
    setSaving(true);
    setError(null);
    try {
      await api.put(url, {
        log_data: log.map((s, i) => ({ ...s, score: cleanScore(s.score, sections[i]?.scoreType ?? "") })),
      });
      setDirty(false);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "Your workout was not saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  function renderScore(s: LogSection, i: number, def: SectionForLog) {
    if (!def.scoreType) return null;
    const perRound = def.scoreType === "time" && def.format === "RFT" ? def.rounds ?? 1 : 1;
    const times = s.score.split(",");
    return (
      <div className="rounded-2xl border border-[#B4E3BD]/25 bg-[#B4E3BD]/5 p-4">
        <p className="mb-2 text-sm font-semibold text-[#B4E3BD]">
          {def.scoreType === "time" ? (perRound > 1 ? "Your time for each round" : "Your finish time") : "Your score"}
        </p>
        {def.scoreType === "time" ? (
          <div className="space-y-2">
            {Array.from({ length: perRound }, (_, r) => (
              <div key={r} className="flex items-end gap-3">
                {perRound > 1 && <span className="w-16 pb-3 text-xs text-gray-400">Round {r + 1}</span>}
                <TimeBoxes label={`Round ${r + 1}`} value={times[r] ?? ""}
                  onChange={(v) => {
                    const next = Array.from({ length: perRound }, (_, x) => times[x] ?? "");
                    next[r] = v;
                    patchSection(i, { score: next.join(",") });
                  }} />
              </div>
            ))}
          </div>
        ) : (
          <label className="block text-xs text-gray-500">
            {SCORE_LABELS[def.scoreType] ?? def.scoreType}
            <input className={`${INPUT} max-w-[12rem]`} inputMode="decimal" placeholder="e.g. 5" value={s.score}
              onChange={(e) => patchSection(i, { score: e.target.value })} />
          </label>
        )}
      </div>
    );
  }

  function renderMovements(s: LogSection, i: number, def: SectionForLog) {
    const rounds = roundsOf(def);
    const current = Math.min(round[s.section_id] ?? 0, Math.max(rounds - 1, 0));
    // "Back Squat (Set 2)" rows are grouped into one card per movement.
    const groups: { name: string; rows: number[] }[] = [];
    s.movements.forEach((m, j) => {
      const name = m.movement_name.replace(/ \(Set \d+\)$/, "");
      const last = groups[groups.length - 1];
      if (name !== m.movement_name && last?.name === name) last.rows.push(j);
      else groups.push({ name, rows: [j] });
    });

    return (
      <>
        {rounds > 1 && (
          <div>
            <p className="mb-2 text-xs text-gray-400">Pick a round, then fill it in.</p>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: rounds }, (_, r) => (
                <button key={r} type="button" aria-pressed={r === current} aria-label={`Round ${r + 1}`}
                  onClick={() => setRound((p) => ({ ...p, [s.section_id]: r }))}
                  className={`h-10 w-10 rounded-full text-sm font-bold ${r === current ? "bg-[#B4E3BD] text-black" : "border border-gray-700 text-gray-400"}`}>
                  {r + 1}
                </button>
              ))}
            </div>
            <button type="button" className="mt-2 text-xs font-semibold text-[#B4E3BD] underline underline-offset-4"
              onClick={() => patchSection(i, {
                movements: s.movements.map((m) => ({
                  ...m,
                  repsPerRound: resize([], rounds, m.repsPerRound?.[current] ?? ""),
                  weightPerRound: resize([], rounds, m.weightPerRound?.[current] ?? ""),
                })),
              })}>
              Use round {current + 1} for all rounds
            </button>
          </div>
        )}

        {groups.map((g) => (
          <div key={g.rows[0]} className="rounded-2xl border border-gray-800 bg-gray-950/50 p-3">
            <p className="text-sm font-semibold text-white">{g.name}</p>
            {g.rows.map((j, n) => {
              const m = s.movements[j];
              const d = def.movements[j];
              if (!d) return null;
              const isSet = m.movement_name !== g.name;
              const unit = UNIT_LABELS[d.prescribed_unit] ?? d.prescribed_unit;
              const reps = rounds ? m.repsPerRound?.[current] ?? "" : m.reps;
              const weight = rounds ? m.weightPerRound?.[current] ?? "" : m.weight;
              const setValue = (field: "reps" | "weight", v: string) => {
                if (!rounds) return patchMovement(i, j, { [field]: v });
                const key = field === "reps" ? "repsPerRound" : "weightPerRound";
                const next = resize(m[key], rounds, "");
                next[current] = v;
                patchMovement(i, j, { [key]: next });
              };
              const plan = [d.prescribed_reps && `${d.prescribed_reps} ${unit.toLowerCase()}`, d.prescribed_weight]
                .filter(Boolean).join(" @ ");
              return (
                <div key={j} className="mt-2">
                  {(isSet || plan) && (
                    <p className="mb-1 text-xs text-gray-500">
                      {isSet && <span className="font-semibold text-gray-300">Set {n + 1}. </span>}
                      {plan && `Coach's plan: ${plan}`}
                    </p>
                  )}
                  <div className="flex gap-2">
                    {!d.hideSets && (
                      <label className="min-w-0 flex-1 text-xs text-gray-500">
                        Sets
                        <input className={INPUT} inputMode="numeric" placeholder="e.g. 3" value={m.sets}
                          onChange={(e) => patchMovement(i, j, { sets: digits(e.target.value) })} />
                      </label>
                    )}
                    <label className="min-w-0 flex-1 text-xs text-gray-500">
                      {unit}
                      <input className={INPUT} placeholder={isMax(d.prescribed_reps) ? "Your max" : "e.g. 10"} value={reps}
                        onChange={(e) => setValue("reps", e.target.value)} />
                    </label>
                    <label className="min-w-0 flex-1 text-xs text-gray-500">
                      Weight (kg)
                      <input className={INPUT} inputMode="decimal" placeholder="e.g. 40" value={weight}
                        onChange={(e) => setValue("weight", e.target.value)} />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {s.movements.length > 0 && <p className="text-xs text-gray-600">No weight used? Leave it empty.</p>}
      </>
    );
  }

  if (!open) return null;

  return (
    <div dir="ltr" className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={requestClose}>
      <div role="dialog" aria-modal="true" aria-label="Log workout" onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full max-w-lg flex-col overflow-hidden bg-gray-900 sm:h-auto sm:max-h-[90vh] sm:rounded-3xl sm:border sm:border-[#B4E3BD]/20">
        <div className="flex items-center justify-between gap-3 border-b border-gray-800 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-white">Log workout</h2>
            <p className="text-xs text-gray-500">Fill in what you did. You can edit it later.</p>
          </div>
          <button type="button" onClick={requestClose} aria-label="Close"
            className="h-10 w-10 shrink-0 rounded-full border border-gray-800 text-gray-400 hover:text-white">✕</button>
        </div>

        <div className="coach-scroll min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {status === "loading" && <p className="py-12 text-center text-sm text-gray-500">Loading your log…</p>}
          {status === "failed" && (
            <div className="rounded-2xl border border-red-900/50 bg-red-950/20 p-5 text-center">
              <p className="text-sm text-red-400">We couldn&apos;t load your log. {error}</p>
              <button type="button" onClick={load} className="mt-3 text-sm font-semibold text-white underline">Try again</button>
            </div>
          )}
          {status === "ready" && log.length === 0 && (
            <p className="py-12 text-center text-sm text-gray-500">This workout has nothing to log yet.</p>
          )}
          {status === "ready" && log.map((s, i) => {
            const def = sections[i];
            if (!def) return null;
            const isOpen = expanded.includes(s.section_id);
            const missing = def.scoreType && !cleanScore(s.score, def.scoreType);
            const target = [def.rpe && `RPE ${def.rpe}`, def.effort && `Effort ${def.effort}`, def.zone && `Zone ${def.zone}`]
              .filter(Boolean).join(", ");
            return (
              <section key={s.section_id} className="rounded-3xl border border-gray-800 bg-gray-950/40">
                <button type="button" aria-expanded={isOpen}
                  onClick={() => setExpanded((p) => (isOpen ? p.filter((x) => x !== s.section_id) : [...p, s.section_id]))}
                  className="flex w-full items-center justify-between gap-3 p-4 text-left">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-[#B4E3BD]">{s.section_label || "Section"}</span>
                    {missing
                      ? <span className="text-xs text-amber-300">Score not added yet</span>
                      : <span className="text-xs text-gray-500">{isOpen ? "Tap to close" : "Tap to open"}</span>}
                  </span>
                  <span aria-hidden className="text-gray-500">{isOpen ? "▴" : "▾"}</span>
                </button>
                {isOpen && (
                  <div className="space-y-3 px-4 pb-4">
                    {target && <p className="text-xs text-gray-400">Coach&apos;s target: {target}</p>}
                    {renderScore(s, i, def)}
                    {renderMovements(s, i, def)}
                    <div>
                      <p className="mb-2 text-xs text-gray-400">How hard was it? (optional)</p>
                      <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                        {Array.from({ length: 10 }, (_, n) => String(n + 1)).map((n) => (
                          <button key={n} type="button" aria-pressed={s.rpe === n}
                            onClick={() => patchSection(i, { rpe: s.rpe === n ? "" : n })}
                            className={`h-10 rounded-xl text-sm font-semibold ${s.rpe === n ? "bg-[#B4E3BD] text-black" : "border border-gray-800 text-gray-400"}`}>
                            {n}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 flex justify-between text-[11px] text-gray-600">
                        <span>1 = very easy</span><span>10 = all out</span>
                      </p>
                    </div>
                    <textarea rows={2} maxLength={500} value={s.note} aria-label="Note"
                      onChange={(e) => patchSection(i, { note: e.target.value })}
                      placeholder="Note (optional), e.g. left knee felt tight"
                      className={`${INPUT} resize-none text-left`} />
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <div className="border-t border-gray-800 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {status === "ready" && error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
          {confirmClose ? (
            <div>
              <p className="mb-3 text-center text-sm text-gray-300">Close without saving your changes?</p>
              <div className="flex gap-3">
                <button type="button" onClick={onClose} className="flex-1 rounded-full border border-red-900/60 py-3 text-sm font-semibold text-red-400">Discard</button>
                <button type="button" onClick={() => setConfirmClose(false)} className="flex-1 rounded-full bg-[#B4E3BD] py-3 text-sm font-semibold text-black">Keep editing</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={save} disabled={saving || status !== "ready" || log.length === 0}
              className="w-full rounded-full bg-[#B4E3BD] py-3 text-sm font-semibold text-black transition hover:bg-white disabled:opacity-50">
              {saving ? "Saving…" : "Save workout"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
