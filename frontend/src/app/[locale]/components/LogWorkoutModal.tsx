"use client";

import { useState, useEffect } from "react";
import { api, getErrorMessage } from "@/lib/api-client";
import { fetchCurrentUser, type CurrentUser } from "@/lib/auth";
import { useBodyScrollLock } from "./useScrollLock";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type LogMovementItem = {
  movement_name: string;
  sets: string;
  reps: string;
  weight: string;
  /** For EMOM: reps per round (index 0 = round 1) */
  repsPerRound?: string[];
  /** For EMOM: weight per round (index 0 = round 1) */
  weightPerRound?: string[];
};

type LogSectionEntry = {
  section_id: string;
  section_label: string;
  score: string;
  movements: LogMovementItem[];
  rpe: string;
  effort: string;
  zone: string;
  /** Per-section note (replaces per-movement notes) */
  note: string;
  /** Section format (e.g. "EMOM") — saved for backwards-compat in the viewer */
  format?: string;
  /** Number of rounds (for EMOM) */
  rounds?: number;
};

type LogData = LogSectionEntry[];

type Props = {
  open: boolean;
  onClose: () => void;
  workoutDate?: string;
  workoutId?: number;
  sections: SectionForLog[];
};

export type MovementDefForLog = {
  movement_name: string;
  prescribed_reps: string;
  prescribed_unit: string;
  prescribed_weight: string | null;
  /** When true, the "Sets" input is hidden — used for single-movement set rows and conditioning movements */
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
  /** Coach-prescribed intensity/effort fields for pre-filling the log */
  rpe?: string;
  effort?: string;
  zone?: string;
};
export default function LogWorkoutModal({ open, onClose, workoutDate, workoutId, sections }: Props) {
  useBodyScrollLock(open);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [logData, setLogData] = useState<LogData>([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRounds, setSelectedRounds] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!open) return;
    fetchCurrentUser().then(setUser);
  }, [open]);

  useEffect(() => {
    if (!open || (!workoutDate && !workoutId)) return;
    let cancelled = false;

    async function loadExisting() {
      setLoading(true);
      setError(null);
      try {
        const url = workoutId
          ? `/workout-logs/mine/${workoutId}`
          : `/workouts/${workoutDate}/logs/mine`;
        const data = await api.get<{ log_data: LogData; updated_at: string }>(url);
        if (!cancelled) {
          setLogData(data.log_data?.length ? mergeLogWithSections(data.log_data, sections) : buildEmptyLog(sections));
        }
      } catch (err) {
        if (!cancelled) {
          setLogData(buildEmptyLog(sections));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    setLogData(buildEmptyLog(sections));
    loadExisting();
    return () => { cancelled = true; };
  }, [open, workoutDate, workoutId, sections]);

  function buildEmptyLog(sectionList: SectionForLog[]): LogData {
    return sectionList.map((sec) => ({
      section_id: sec.id,
      section_label: sec.label,
      score: "",
      rpe: sec.rpe ?? "",
      effort: sec.effort ?? "",
      zone: sec.zone ?? "",
      note: "",
      format: sec.format,
      rounds: sec.rounds,
      movements: sec.movements.map((def) => {
        const isEmom = sec.format === "EMOM";
        const repsCount = sec.rounds ?? 0;
        return {
          movement_name: def.movement_name,
          sets: "",
          reps: def.prescribed_reps?.toUpperCase() === "X" ? "Max" : (def.prescribed_reps || ""),
          weight: def.prescribed_weight || "",
          // For EMOM: initialize reps & weight per round from the prescribed values
          repsPerRound: isEmom && repsCount > 0
            ? Array(repsCount).fill(def.prescribed_reps?.toUpperCase() === "X" ? "Max" : (def.prescribed_reps || ""))
            : undefined,
          weightPerRound: isEmom && repsCount > 0
            ? Array(repsCount).fill(def.prescribed_weight || "")
            : undefined,
        };
      }),
    }));
  }

  function mergeLogWithSections(existing: LogData, sectionList: SectionForLog[]): LogData {
    return sectionList.map((sec) => {
      const existingSection = existing.find((e) => e.section_id === sec.id);
      const isEmom = sec.format === "EMOM";
      const repsCount = sec.rounds ?? 0;
      return {
        section_id: sec.id,
        section_label: sec.label,
        score: existingSection?.score ?? "",
        rpe: existingSection?.rpe ?? sec.rpe ?? "",
        effort: existingSection?.effort ?? sec.effort ?? "",
        zone: existingSection?.zone ?? sec.zone ?? "",
        note: existingSection?.note ?? "",
        format: existingSection?.format ?? sec.format,
        rounds: existingSection?.rounds ?? sec.rounds,
        movements: sec.movements.map((def) => {
          const existingMov = existingSection?.movements?.find((m) => m.movement_name === def.movement_name);
          const prescribedReps = def.prescribed_reps?.toUpperCase() === "X" ? "Max" : (def.prescribed_reps || "");
          if (existingMov) {
            return {
              movement_name: existingMov.movement_name,
              sets: existingMov.sets ?? "",
              reps: existingMov.reps ?? "",
              weight: existingMov.weight ?? "",
              repsPerRound: isEmom && repsCount > 0
                ? (existingMov.repsPerRound?.length === repsCount
                    ? existingMov.repsPerRound
                    : Array(repsCount).fill(prescribedReps))
                : undefined,
              weightPerRound: isEmom && repsCount > 0
                ? (existingMov.weightPerRound?.length === repsCount
                    ? existingMov.weightPerRound
                    : Array(repsCount).fill(def.prescribed_weight || ""))
                : undefined,
            };
          }
          return {
            movement_name: def.movement_name,
            sets: "",
            reps: prescribedReps,
            weight: def.prescribed_weight || "",
            repsPerRound: isEmom && repsCount > 0
              ? Array(repsCount).fill(prescribedReps)
              : undefined,
            weightPerRound: isEmom && repsCount > 0
              ? Array(repsCount).fill(def.prescribed_weight || "")
              : undefined,
          };
        }),
      };
    });
  }

  function updateSectionScore(sIdx: number, value: string) {
    setLogData((prev) => {
      const next = [...prev];
      next[sIdx] = { ...next[sIdx], score: value };
      return next;
    });
  }

  function updateSection(sIdx: number, field: "rpe" | "effort" | "zone", value: string) {
    setLogData((prev) => {
      const next = [...prev];
      next[sIdx] = { ...next[sIdx], [field]: value };
      return next;
    });
  }

  function updateMovement(sIdx: number, mIdx: number, field: keyof LogMovementItem, value: string) {
    setLogData((prev) => {
      const next = [...prev];
      const mov = { ...next[sIdx].movements[mIdx], [field]: value };
      next[sIdx] = {
        ...next[sIdx],
        movements: [...next[sIdx].movements.slice(0, mIdx), mov, ...next[sIdx].movements.slice(mIdx + 1)],
      };
      return next;
    });
  }

  /** Update reps for a specific round in an EMOM movement */
  function updateMovementRoundReps(sIdx: number, mIdx: number, roundIndex: number, value: string) {
    setLogData((prev) => {
      const next = [...prev];
      const mov = next[sIdx].movements[mIdx];
      const repsPerRound = [...(mov.repsPerRound ?? [])];
      repsPerRound[roundIndex] = value;
      const updated = { ...mov, repsPerRound };
      next[sIdx] = {
        ...next[sIdx],
        movements: [...next[sIdx].movements.slice(0, mIdx), updated, ...next[sIdx].movements.slice(mIdx + 1)],
      };
      return next;
    });
  }

  /** Update weight for a specific round in an EMOM movement */
  function updateMovementRoundWeight(sIdx: number, mIdx: number, roundIndex: number, value: string) {
    setLogData((prev) => {
      const next = [...prev];
      const mov = next[sIdx].movements[mIdx];
      const weightPerRound = [...(mov.weightPerRound ?? [])];
      weightPerRound[roundIndex] = value;
      const updated = { ...mov, weightPerRound };
      next[sIdx] = {
        ...next[sIdx],
        movements: [...next[sIdx].movements.slice(0, mIdx), updated, ...next[sIdx].movements.slice(mIdx + 1)],
      };
      return next;
    });
  }

  function setSelectedRound(sIdx: number, roundIndex: number) {
    const key = `sec_${sIdx}`;
    setSelectedRounds((prev) => ({ ...prev, [key]: roundIndex }));
  }

  /** Copy the current round's reps & weights to all other rounds in an EMOM section */
  function copyToOtherRounds(sIdx: number) {
    setLogData((prev) => {
      const next = [...prev];
      const section = next[sIdx];
      const isEmom = section.format === "EMOM" && (section.rounds ?? 0) > 0;
      if (!isEmom) return next;
      const roundKey = `sec_${sIdx}`;
      const sourceRound = selectedRounds[roundKey] ?? 0;
      const rounds = section.rounds ?? 0;

      const updatedMovements = section.movements.map((mov) => {
        if (!mov.repsPerRound || !mov.weightPerRound) return mov;
        const sourceReps = mov.repsPerRound[sourceRound] ?? "";
        const sourceWeight = mov.weightPerRound[sourceRound] ?? "";
        const newReps = [...mov.repsPerRound];
        const newWeight = [...mov.weightPerRound];
        for (let r = 0; r < rounds; r++) {
          if (r !== sourceRound) {
            newReps[r] = sourceReps;
            newWeight[r] = sourceWeight;
          }
        }
        return { ...mov, repsPerRound: newReps, weightPerRound: newWeight };
      });
      next[sIdx] = { ...section, movements: updatedMovements };
      return next;
    });
  }

  async function handleSave() {
    if (!workoutDate && !workoutId) return;
    setSaving(true);
    setError(null);
    try {
      const url = workoutId
        ? `/workout-logs/mine/${workoutId}`
        : `/workouts/${workoutDate}/logs/mine`;
      await api.put(url, { log_data: logData });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "Failed to save workout log"));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/60 backdrop-blur-sm pt-4 pb-12" onClick={onClose}>
      <div className="mx-4 w-full max-w-lg rounded-3xl border border-gray-800 bg-gray-900 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-gray-800 px-6 py-4">
          <h2 className="text-lg font-bold text-white">Log Workout</h2>
          <button type="button" onClick={onClose} className="rounded-full p-1 text-gray-500 transition hover:text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-6 py-4 max-h-[60vh] overflow-y-auto space-y-5">
          {loading && <div className="py-8 text-center text-sm text-gray-500">Loading your previous log...</div>}
          {!loading && logData.length === 0 && <div className="py-8 text-center text-sm text-gray-500">No sections to log.</div>}
          {!loading && logData.map((section, sIdx) => {
            const secMeta = sections[sIdx];
            const isTimeScore = secMeta?.scoreType === "time";
            return (
            <div key={section.section_id}>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#B4E3BD]">{section.section_label}</p>

              {/* ── Score input (only when score target is set) ──────────────── */}
              {secMeta?.scoreType && (
              <div className="mb-3 rounded-xl border border-[#B4E3BD]/20 bg-[#B4E3BD]/5 px-4 py-3">
                <span className="block text-[10px] text-gray-500 mb-1.5">
                  {isTimeScore
                    ? "Finish time"
                    : (secMeta?.format === "AMRAP" ? "Score — completed" : "Score")}{" "}
                  {secMeta?.scoreType && !isTimeScore ? `${secMeta.scoreType}${secMeta.ranking_direction === "Lower" ? " ↓" : secMeta.ranking_direction === "Higher" ? " ↑" : ""}` : ""}
                </span>
                {isTimeScore && secMeta?.format === "RFT" && secMeta?.rounds && secMeta.rounds > 1 ? (
                  /* ── RFT: one time input per round ──────────────── */
                  <div className="space-y-2">
                    <p className="text-[10px] text-gray-600">Per round (min:sec)</p>
                    <div className="flex flex-wrap gap-3">
                      {Array.from({ length: secMeta.rounds }).map((_, rIdx) => {
                        const roundTimes = section.score.split(",");
                        const roundVal = roundTimes[rIdx] ?? "";
                        const parts = roundVal.split(":");
                        return (
                          <div key={rIdx} className="flex items-center gap-1">
                            <span className="text-[10px] text-gray-600 w-4">{rIdx + 1}</span>
                            <input
                              type="text"
                              value={parts[0] ?? ""}
                              onChange={(e) => {
                                const times = section.score.split(",");
                                const curParts = (times[rIdx] ?? "").split(":");
                                times[rIdx] = `${e.target.value || ""}:${curParts[1] ?? ""}`;
                                updateSectionScore(sIdx, times.join(","));
                              }}
                              placeholder="0"
                              inputMode="numeric"
                              className="w-12 rounded-lg border border-gray-800 bg-gray-950 px-1.5 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
                            />
                            <span className="text-xs text-gray-500">:</span>
                            <input
                              type="text"
                              value={parts[1] ?? ""}
                              onChange={(e) => {
                                const times = section.score.split(",");
                                const curParts = (times[rIdx] ?? "").split(":");
                                times[rIdx] = `${curParts[0] ?? ""}:${e.target.value || ""}`;
                                updateSectionScore(sIdx, times.join(","));
                              }}
                              placeholder="00"
                              inputMode="numeric"
                              className="w-12 rounded-lg border border-gray-800 bg-gray-950 px-1.5 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : isTimeScore ? (
                  /* ── Single min:sec input — for FOR_TIME, CHIPPER, etc. ── */
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={(() => { const parts = section.score.split(":"); return parts[0] ?? ""; })()}
                      onChange={(e) => {
                        const parts = section.score.split(":");
                        const newScore = `${e.target.value || ""}:${parts[1] ?? ""}`;
                        updateSectionScore(sIdx, newScore);
                      }}
                      placeholder="min"
                      inputMode="numeric"
                      className="w-16 rounded-lg border border-gray-800 bg-gray-950 px-2 py-2 text-center text-sm text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
                    />
                    <span className="text-sm font-semibold text-gray-500">:</span>
                    <input
                      type="text"
                      value={(() => { const parts = section.score.split(":"); return parts[1] ?? ""; })()}
                      onChange={(e) => {
                        const parts = section.score.split(":");
                        const newScore = `${parts[0] ?? ""}:${e.target.value || ""}`;
                        updateSectionScore(sIdx, newScore);
                      }}
                      placeholder="sec"
                      inputMode="numeric"
                      className="w-16 rounded-lg border border-gray-800 bg-gray-950 px-2 py-2 text-center text-sm text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
                    />
                  </div>
                ) : (
                  /* ── Number input + unit label — for rounds, cal, meters etc. ── */
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={section.score}
                      onChange={(e) => updateSectionScore(sIdx, e.target.value)}
                      placeholder="0"
                      inputMode="numeric"
                      className="w-20 rounded-lg border border-gray-800 bg-gray-950 px-2 py-2 text-center text-sm text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]"
                    />
                    <span className="text-xs font-medium text-gray-500">
                      {secMeta?.scoreType || "score"}
                    </span>
                  </div>
                )}
              </div>
            )}
              {/* ── RPE / Effort / Zone ────────────────────────────────── */}
              <div className="mb-3 grid grid-cols-3 gap-2">
                <div>
                  <span className="block text-[10px] text-gray-600">RPE</span>
                  <input type="text" value={section.rpe}
                    onChange={(e) => updateSection(sIdx, "rpe", e.target.value)}
                    placeholder="e.g. 7"
                    className="w-full rounded-lg border border-gray-800 bg-gray-950 px-2 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]" />
                </div>
                <div>
                  <span className="block text-[10px] text-gray-600">Effort</span>
                  <input type="text" value={section.effort}
                    onChange={(e) => updateSection(sIdx, "effort", e.target.value)}
                    placeholder="e.g. Moderate"
                    className="w-full rounded-lg border border-gray-800 bg-gray-950 px-2 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]" />
                </div>
                <div>
                  <span className="block text-[10px] text-gray-600">Zone</span>
                  <input type="text" value={section.zone}
                    onChange={(e) => updateSection(sIdx, "zone", e.target.value)}
                    placeholder="e.g. 2"
                    className="w-full rounded-lg border border-gray-800 bg-gray-950 px-2 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]" />
                </div>
              </div>

              {/* ── AMRAP instruction ─────────────────────────────────────────── */}
              {(secMeta as any)?.format === "AMRAP" && (
                <div className="mb-3 rounded-lg border border-[#B4E3BD]/10 bg-[#B4E3BD]/5 px-3 py-2">
                  <p className="text-[10px] text-gray-500 italic">Enter your reps for the last round</p>
                </div>
              )}

              {section.movements.length === 0 && <p className="text-xs text-gray-600">&mdash;</p>}

              {/* ── EMOM round selector (per-section) ────────────────────────── */}
              {secMeta?.format === "EMOM" && (secMeta.rounds ?? 0) > 1 && (
                <div className="mb-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-semibold text-gray-500">Round</span>
                    <button
                      type="button"
                      onClick={() => copyToOtherRounds(sIdx)}
                      title="Copy current round's reps &amp; weights to all other rounds"
                      className="rounded-md border border-dashed border-gray-700 px-2 py-0.5 text-[9px] font-medium text-gray-500 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD]"
                    >
                      Copy to other rounds
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: secMeta.rounds ?? 0 }, (_, ri) => {
                      const roundKey = `sec_${sIdx}`;
                      const currentRound = selectedRounds[roundKey] ?? 0;
                      const isActive = ri === currentRound;
                      return (
                        <button
                          key={ri}
                          type="button"
                          onClick={() => setSelectedRound(sIdx, ri)}
                          className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-all ${
                            isActive
                              ? "bg-[#B4E3BD] text-black shadow-sm shadow-[#B4E3BD]/30 scale-110"
                              : "border border-gray-700 bg-gray-950 text-gray-400 hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD]"
                          }`}
                        >
                          {ri + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {section.movements.map((mov, mIdx) => {
                  const def = secMeta?.movements?.[mIdx];
                  const isMax = mov.reps === "Max";
                  const placeReps = def?.prescribed_reps?.toUpperCase() === "X" ? "Max" : (def?.prescribed_reps || "Max");
                  const isEmomMov = secMeta?.format === "EMOM" && (secMeta.rounds ?? 0) > 0;
                  const roundKey = `sec_${sIdx}`;
                  const currentRound = selectedRounds[roundKey] ?? 0;
                  return (
                  <div key={mIdx} className="rounded-xl border border-gray-800 bg-gray-950/60 p-3 transition hover:border-gray-700">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-gray-200">{mov.movement_name}</span>
                      {def?.prescribed_reps && (
                        <span className="text-[9px] text-gray-600">Prescribed: {def.prescribed_reps} {def.prescribed_unit}{def.prescribed_weight ? ` @ ${def.prescribed_weight}` : ""}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!def?.hideSets && (
                      <div>
                        <span className="block text-[10px] text-gray-600">Sets</span>
                        <input type="text" value={mov.sets}
                          onChange={(e) => updateMovement(sIdx, mIdx, "sets", e.target.value)}
                          placeholder="—" className="w-12 rounded-lg border border-gray-800 bg-gray-950 px-2 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]" />
                      </div>
                      )}
                      <div>
                        <span className="block text-[10px] text-gray-600">
                          {isEmomMov
                            ? `Reps Rnd ${currentRound + 1}`
                            : secMeta?.format === "AMRAP"
                              ? "Last round"
                              : "Reps"}
                        </span>
                        <input type="text" value={isEmomMov && mov.repsPerRound ? (mov.repsPerRound[currentRound] ?? "") : mov.reps}
                          onChange={(e) => {
                            const val = e.target.value;
                            const normalized = val === "X" || val === "x" ? "Max" : val;
                            if (isEmomMov && mov.repsPerRound) {
                              updateMovementRoundReps(sIdx, mIdx, currentRound, normalized);
                            } else {
                              updateMovement(sIdx, mIdx, "reps", normalized);
                            }
                          }}
                          onFocus={() => {
                            if (mov.reps === "Max") {
                              if (isEmomMov && mov.repsPerRound) {
                                updateMovementRoundReps(sIdx, mIdx, currentRound, "");
                              } else {
                                updateMovement(sIdx, mIdx, "reps", "");
                              }
                            }
                          }}
                          placeholder={secMeta?.format === "AMRAP" ? "Last round" : placeReps}
                          className={`w-14 rounded-lg border px-2 py-1.5 text-center text-xs outline-none transition ${
                            isMax
                              ? "border-[#B4E3BD]/40 bg-[#B4E3BD]/10 font-bold text-[#B4E3BD]"
                              : "border-gray-800 bg-gray-950 text-white placeholder:text-gray-600 focus:border-[#B4E3BD]"
                          }`} />
                      </div>
                      <div>
                        <span className="block text-[10px] text-gray-600">{isEmomMov ? `Weight Rnd ${currentRound + 1}` : "Weight"}</span>
                        {isEmomMov && mov.weightPerRound ? (
                          <input type="text" value={mov.weightPerRound[currentRound] ?? ""}
                            onChange={(e) => updateMovementRoundWeight(sIdx, mIdx, currentRound, e.target.value)}
                            placeholder={def?.prescribed_weight || "—"}
                            className="w-16 rounded-lg border border-gray-800 bg-gray-950 px-2 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]" />
                        ) : (
                          <input type="text" value={mov.weight}
                            onChange={(e) => updateMovement(sIdx, mIdx, "weight", e.target.value)}
                            placeholder={def?.prescribed_weight || "—"}
                            className="w-16 rounded-lg border border-gray-800 bg-gray-950 px-2 py-1.5 text-center text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD]" />
                        )}
                      </div>
                    </div>
                  </div>
                );})}
              </div>

              {/* ── Per-section note (replaces per-movement notes) ────────────── */}
              <textarea
                value={section.note}
                onChange={(e) => {
                  setLogData((prev) => {
                    const next = [...prev];
                    next[sIdx] = { ...next[sIdx], note: e.target.value };
                    return next;
                  });
                }}
                placeholder="Add a Note to this Result"
                rows={2}
                className="mt-3 w-full resize-none rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-xs text-white placeholder:text-gray-600 outline-none transition focus:border-[#B4E3BD] focus:bg-gray-900"
              />
            </div>
          )})}
        </div>

        {error && <div className="mx-6 mb-2 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-400">{error}</div>}

        <div className="flex items-center justify-end gap-3 border-t border-gray-800 px-6 py-4">
          <button type="button" onClick={onClose}
            className="rounded-full border border-gray-800 px-5 py-2 text-sm font-semibold text-gray-300 transition hover:border-gray-600">
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving || loading}
            className="rounded-full bg-[#B4E3BD] px-6 py-2.5 text-sm font-semibold text-black transition-all hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Saving..." : "Save log"}
          </button>
        </div>
      </div>
    </div>
  );
}