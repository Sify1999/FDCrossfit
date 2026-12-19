"use client";

import { useEffect, useMemo, useState } from "react";
import {
  JALALI_WEEKDAYS,
  formatJalaliFull,
  formatJalaliMonthYear,
  isoToJalali,
  jalaliMonthLength,
  jalaliToIso,
  jalaliWeekday,
  todayLocalIso,
} from "@/lib/jalali";

type Props = {
  /** Gregorian ISO date (YYYY-MM-DD) */
  value: string | null;
  onChange: (iso: string) => void;
  /** Disable all controls (e.g. while saving) */
  disabled?: boolean;
};

/**
 * Compact Iranian (Jalali) calendar picker. Months are shown in Finglish
 * (Farvardin … Esfand) and the value is exchanged as a Gregorian ISO date.
 */
export default function JalaliDatePicker({ value, onChange, disabled = false }: Props) {
  const todayIso = useMemo(() => todayLocalIso(), []);
  const initial = useMemo(() => {
    const j = value ? isoToJalali(value) : null;
    if (j) return { jy: j.jy, jm: j.jm };
    const t = isoToJalali(todayIso);
    return t ? { jy: t.jy, jm: t.jm } : { jy: 1405, jm: 1 };
  }, [value, todayIso]);

  const [view, setView] = useState(initial);

  // Jump to the selected date's month when the value changes from outside
  // (for example the "Today" button or picking an assigned cycle).
  useEffect(() => {
    const j = value ? isoToJalali(value) : null;
    if (j) setView({ jy: j.jy, jm: j.jm });
  }, [value]);

  function stepMonth(delta: number) {
    setView((v) => {
      let jm = v.jm + delta;
      let jy = v.jy;
      while (jm < 1) {
        jm += 12;
        jy -= 1;
      }
      while (jm > 12) {
        jm -= 12;
        jy += 1;
      }
      return { jy, jm };
    });
  }

  function stepYear(delta: number) {
    setView((v) => ({ ...v, jy: v.jy + delta }));
  }

  const cells = useMemo(() => {
    const daysInMonth = jalaliMonthLength(view.jy, view.jm);
    const firstWeekday = jalaliWeekday(view.jy, view.jm, 1);
    const out: ({ day: number; iso: string } | null)[] = Array.from(
      { length: firstWeekday },
      () => null
    );
    for (let day = 1; day <= daysInMonth; day += 1) {
      out.push({ day, iso: jalaliToIso(view.jy, view.jm, day) });
    }
    return out;
  }, [view.jy, view.jm]);

  const navBtn =
    "flex h-8 w-8 items-center justify-center rounded-full border border-gray-800 text-gray-300 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD] disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-950/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepYear(-1)}
            disabled={disabled}
            aria-label="Previous year"
            className={navBtn}
          >
            <span className="text-[11px] font-bold">«</span>
          </button>
          <button
            type="button"
            onClick={() => stepMonth(-1)}
            disabled={disabled}
            aria-label="Previous month"
            className={navBtn}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
        </div>
        <p className="text-sm font-bold text-white" aria-live="polite">
          {formatJalaliMonthYear(view.jy, view.jm)}
        </p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepMonth(1)}
            disabled={disabled}
            aria-label="Next month"
            className={navBtn}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => stepYear(1)}
            disabled={disabled}
            aria-label="Next year"
            className={navBtn}
          >
            <span className="text-[11px] font-bold">»</span>
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center">
        {JALALI_WEEKDAYS.map((d) => (
          <span key={d} className="py-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
            {d}
          </span>
        ))}
        {cells.map((cell, i) => {
          if (!cell) return <span key={`blank-${i}`} aria-hidden />;
          const selected = cell.iso === value;
          const isToday = cell.iso === todayIso;
          return (
            <button
              key={cell.iso}
              type="button"
              disabled={disabled}
              onClick={() => onChange(cell.iso)}
              aria-pressed={selected}
              aria-label={formatJalaliFull(cell.iso)}
              className={`flex h-9 items-center justify-center rounded-xl text-sm font-semibold tabular-nums outline-none transition focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/60 disabled:cursor-not-allowed disabled:opacity-50 ${
                selected
                  ? "bg-[#B4E3BD] text-black shadow-[0_6px_18px_rgba(180,227,189,0.18)]"
                  : isToday
                    ? "border border-[#B4E3BD]/60 bg-[#B4E3BD]/10 text-[#B4E3BD] hover:bg-[#B4E3BD]/20"
                    : "border border-transparent text-gray-200 hover:border-[#B4E3BD]/40 hover:bg-gray-800"
              }`}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-800 pt-2.5">
        <p className="min-w-0 truncate text-xs text-gray-400">
          Selected:{" "}
          <span className="font-semibold text-[#B4E3BD]">
            {value ? formatJalaliFull(value) : "—"}
          </span>
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(todayIso)}
          className="shrink-0 rounded-full border border-gray-700 px-3 py-1 text-[11px] font-semibold text-gray-300 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD] disabled:opacity-50"
        >
          Today
        </button>
      </div>
    </div>
  );
}
