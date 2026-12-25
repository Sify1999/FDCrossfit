"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/lib/navigation";
import { api, ApiError, getErrorMessage } from "@/lib/api-client";
import { clearTokens, fetchCurrentUser, type CurrentUser } from "@/lib/auth";
import MyRecordsModal from "../components/MyRecordsModal";
import RecordsEditor from "../components/RecordsEditor";
import { useBodyScrollLock } from "../components/useScrollLock";
import WorkoutComments from "../components/WorkoutComments";
import WorkoutSectionModal from "../components/workout-builder/WorkoutSectionModal";
import type { WorkoutSection as StructuredSection } from "../components/workout-builder/types";
import { formatSection } from "../components/workout-builder/section-formatter";
import { ConfirmDialog } from "../components/workout-builder/UiHelpers";
import LogWorkoutModal, { type SectionForLog } from "../components/LogWorkoutModal";
import CycleAthletesModal from "../components/CycleAthletesModal";
import AppendCycleModal, { type AppendResult } from "../components/AppendCycleModal";
import DayContextMenu, { type DayClipboard } from "../components/DayContextMenu";
import NotificationsPanel, { useNotifications, type NotificationItem } from "../components/NotificationsPanel";
import DirectMessagesPanel from "../components/DirectMessagesPanel";
import type { LogReply } from "../components/LogReply";
import { useDirectMessages } from "@/lib/use-direct-messages";
import AssignCycleModal from "../components/AssignCycleModal";
import {
  dayNumberToIso,
  daysBetweenIso,
  formatJalali,
  formatJalaliFull,
  formatWeekday,
  isoToJalali,
  jalaliMonthName,
  todayLocalIso,
} from "@/lib/jalali";
// ─────────────────────────────────────────────
// Icons — one tiny helper so every icon shares the same stroke style
// ─────────────────────────────────────────────

const ICON_PATHS = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5",
  athletes:
    "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  cycles: "M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  left: "M15 18l-6-6 6-6",
  right: "M9 18l6-6-6-6",
  up: "M18 15l-6-6-6 6",
  down: "M6 9l6 6 6-6",
  plus: "M12 5v14M5 12h14",
  pencil: "M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z",
  trash:
    "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-.9 12.1A2 2 0 0 1 16.1 20H7.9a2 2 0 0 1-2-1.9L5 6",
  menu: "M4 6h16M4 12h16M4 18h16",
  x: "M18 6 6 18M6 6l12 12",
  search: "M21 21l-4.3-4.3M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z",
  trophy:
    "M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1.1 1.2C7.8 18.5 7 19.8 7 21M14 14.7V17c0 .6.5 1 1.1 1.2 1.1.3 1.9 1.6 1.9 2.8M18 2H6v7a6 6 0 0 0 12 0V2Z",
  check: "M20 6 9 17l-5-5",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  layers: "M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5",
  copy: "M11 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
  clipboard: "M9 4h6M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1ZM8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 12h6M9 16h4",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z",
  arrow: "m6 9 6 6 6-6",
  question: "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3m.1 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
} as const;

type IconName = keyof typeof ICON_PATHS;

function Ico({
  name,
  size = 18,
  className = "",
  stroke = 1.9,
}: {
  name: IconName;
  size?: number;
  className?: string;
  stroke?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type DashboardView = "home" | "athletes" | "training-cycles" | "notifications" | "messages";

type WorkoutSection = {
  id: string;
  label: string;
  content: string;
};

type Workout = {
  title: string;
  coachName?: string;
  sections: WorkoutSection[];
  isRestDay?: boolean;
};

type CycleWorkout = {
  id: number;
  title: string;
  coach_name: string | null;
  sections: WorkoutSection[];
  cycle_id: number;
  day_number: number;
  is_rest_day: boolean;
};

type TrainingCycle = {
  id: number;
  name: string;
  day_count: number;
  /** Gregorian ISO date day 1 falls on for the current user */
  start_date: string | null;
  created_at: string;
  updated_at: string;
  is_default: boolean;
};


type Athlete = {
  id: number;
  username: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: Role;
};


const ADD_DAYS_STEP = 30;
const BLOCK_DAYS = 30;
const blockStart = (day: number) => Math.floor((day - 1) / BLOCK_DAYS) * BLOCK_DAYS + 1;

// ─────────────────────────────────────────────
// Backend calls
// ─────────────────────────────────────────────

/** Coaches and admins see every cycle; members only see the ones assigned to them. */
async function fetchCycles(seesAll: boolean): Promise<TrainingCycle[]> {
  return api.get<TrainingCycle[]>(seesAll ? "/cycles" : "/cycle-assignments/mine");
}

async function createCycle(name: string): Promise<TrainingCycle> {
  return api.post<TrainingCycle>("/cycles", { name });
}

async function updateCycle(
  cycleId: number,
  data: { name?: string; day_count?: number }
): Promise<TrainingCycle> {
  return api.put<TrainingCycle>(`/cycles/${cycleId}`, data);
}

async function deleteCycle(cycleId: number): Promise<void> {
  await api.delete(`/cycles/${cycleId}`);
}
async function setDefaultCycle(cycleId: number): Promise<TrainingCycle> {
  return api.put<TrainingCycle>(`/cycles/${cycleId}/default`);
}

async function clearDefaultCycle(cycleId: number): Promise<TrainingCycle> {
  return api.delete<TrainingCycle>(`/cycles/${cycleId}/default`);
}

async function fetchCycleWorkouts(
  cycleId: number,
  dayFrom: number,
  dayTo: number
): Promise<CycleWorkout[]> {
  return api.get<CycleWorkout[]>(`/cycles/${cycleId}/workouts?day_from=${dayFrom}&day_to=${dayTo}`);
}

async function persistCycleWorkout(
  cycleId: number,
  dayNumber: number,
  workout: Workout,
): Promise<CycleWorkout> {
  return api.put<CycleWorkout>(`/cycles/${cycleId}/days/${dayNumber}`, {
    title: workout.title,
    coach_name: workout.coachName || null,
    sections: workout.sections,
    is_rest_day: workout.isRestDay ?? false,
  });
}

async function deleteCycleWorkoutRemote(cycleId: number, dayNumber: number): Promise<void> {
  await api.delete(`/cycles/${cycleId}/days/${dayNumber}`);
}

/** Extract movement names + prescribed values from a workout's structured sections for logging */
function extractMovementsForLog(sections: WorkoutSection[]): SectionForLog[] {
  return sections.map((s: any) => {
    let movementDefs: SectionForLog["movements"] = [];

    if (s.type === "single" && s.movement_name) {
      if (s.movement_sets && s.movement_sets.length > 0) {
        movementDefs = s.movement_sets.map((ms: any, i: number) => ({
          movement_name: `${s.movement_name} (Set ${i + 1})`,
          prescribed_reps: ms.reps || "",
          prescribed_unit: "reps",
          prescribed_weight: ms.weight || null,
          hideSets: true,
        }));
      } else {
        movementDefs = [
          {
            movement_name: s.movement_name,
            prescribed_reps: s.reps || "",
            prescribed_unit: "reps",
            prescribed_weight: s.weight || null,
          },
        ];
      }
    } else if (s.type === "complex" || s.type === "conditioning") {
      let allMovements: any[] = [];
      if (s.movements) allMovements = allMovements.concat(s.movements);
      if (s.format === "EMOM" && s.interval_groups) {
        for (const group of s.interval_groups) {
          if (group.movements) allMovements = allMovements.concat(group.movements);
        }
      }
      movementDefs = allMovements
        .map((m: any) => ({
          movement_name: m.movement_name || "",
          prescribed_reps: m.reps || "",
          prescribed_unit: m.unit || "reps",
          prescribed_weight: m.weight || null,
          hideSets: s.type === "conditioning",
        }))
        .filter((m: any) => m.movement_name);
    }

    return {
      id: s.id,
      label: s.label,
      movements: movementDefs,
      scoreType: s.score_type || "",
      ranking_direction: s.ranking_direction || "",
      format: s.format || "",
      rounds: s.rounds ?? undefined,
      timeCapMinutes: s.time_cap_minutes ?? undefined,
      rpe: s.rpe ?? undefined,
      effort: s.effort ?? undefined,
      zone: s.zone ?? undefined,
    };
  });
}

// ─────────────────────────────────────────────
// Day slider
//   - mouse: click-and-drag with momentum (drag never swallows a real click)
//   - touch: native scrolling
//   - trackpad / wheel: vertical wheel scrolls the slider sideways, but only
//     while it can still move, so the page never gets "stuck"
//   - arrows (desktop) + keyboard ← →
//   - the selected day is always centred
// ─────────────────────────────────────────────

function BlockCard({
  dir,
  from,
  to,
  loading,
  disabled,
  onClick,
}: {
  dir: "prev" | "next";
  from: number;
  to: number;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      draggable={false}
      aria-label={`Load days ${from} to ${to}`}
      className="flex min-w-[84px] shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-[#B4E3BD]/40 bg-[#B4E3BD]/5 px-3 py-3 text-[#B4E3BD] transition hover:border-[#B4E3BD] hover:bg-[#B4E3BD]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/60 disabled:cursor-wait disabled:opacity-60"
    >
      {loading ? <Spinner /> : <Ico name={dir === "prev" ? "left" : "right"} size={16} />}
      <span className="mt-1 text-[10px] font-semibold">{dir === "prev" ? "Previous" : "Next"}</span>
      <span className="text-[10px] font-medium tabular-nums opacity-70">
        {from}–{to}
      </span>
    </button>
  );
}

function DaySlider({
  first,
  last,
  total,
  selected,
  programmed,
  restDays,
  onSelect,
  onLoadPrev,
  onLoadNext,
  loadingDir,
  onAddDays,
  onDayMenu,
  menuDay,
  startDate,
  todayDay,
  centerOn,
}: {
  /** Coaches only: right-click / long-press on a day */
  onDayMenu?: (day: number, anchor: { x: number; y: number }) => void;
  /** The day whose menu is open (gets a ring) */
  menuDay?: number | null;

  /** First / last day currently loaded */
  first: number;
  last: number;
  /** Total days in the cycle */
  total: number;
  selected: number;
  programmed: Set<number>;
  /** Days that are rest days (shown with a moon instead of the dot) */
  restDays?: Set<number>;
  onSelect: (day: number) => void;
  onLoadPrev: () => void;
  onLoadNext: () => void;
  loadingDir: "prev" | "next" | null;
  onAddDays?: () => void;
  /** Gregorian ISO date day 1 falls on — drives the Jalali date shown per day */
  startDate: string | null;
  /** The day number that is today, if it's in this cycle (gets its own styling) */
  todayDay?: number | null;
  /** Bumped whenever the parent wants the slider to (re)centre on `selected`, e.g. on first open */
  centerOn?: number;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [dragging, setDragging] = useState(false);
  const suppressClick = useRef(false);
  const momentumRef = useRef<number | null>(null);
  const firstCenter = useRef(true);
  const lastWidth = useRef(0);
  const lastFirst = useRef(first);

  const hasPrev = first > 1;
  const hasNext = last < total;

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const next = { left: el.scrollLeft > 4, right: el.scrollLeft < max - 4 };
    setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  }, []);

  const stopMomentum = useCallback(() => {
    if (momentumRef.current !== null) {
      cancelAnimationFrame(momentumRef.current);
      momentumRef.current = null;
    }
  }, []);

  // Cards added BEFORE the current ones would push everything to the right and
  // make the slider "jump". Keep the visible days where they are instead.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (first < lastFirst.current) el.scrollLeft += el.scrollWidth - lastWidth.current;
    lastFirst.current = first;
    lastWidth.current = el.scrollWidth;
  });


  const pressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const longPressed = useRef(false);

  const cancelPress = useCallback(() => {
    if (pressRef.current) {
      window.clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    }
  }, []);
  useEffect(() => cancelPress, [cancelPress]);

  /** Phones: hold a day for ~½ second. Scrolling or moving the finger cancels it. */
  function startPress(e: React.PointerEvent<HTMLButtonElement>, day: number) {
    longPressed.current = false;
    if (!onDayMenu || e.pointerType === "mouse") return;
    cancelPress();
    const x = e.clientX;
    const y = e.clientY;
    pressRef.current = {
      x,
      y,
      timer: window.setTimeout(() => {
        pressRef.current = null;
        longPressed.current = true;
        navigator.vibrate?.(12);
        onDayMenu(day, { x, y });
      }, 450),
    };
  }

  function movePress(e: React.PointerEvent) {
    const p = pressRef.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelPress();
  }

  /** Desktop right-click, the keyboard menu key / Shift+F10, and Android's long-press event. */
  function openMenuFromEvent(e: React.MouseEvent<HTMLButtonElement>, day: number) {
    if (!onDayMenu) return;
    e.preventDefault();
    cancelPress();
    if (longPressed.current) return; // our long-press already opened it
    let x = e.clientX;
    let y = e.clientY;
    if (x === 0 && y === 0) {
      const r = e.currentTarget.getBoundingClientRect(); // opened with the keyboard
      x = r.left + r.width / 2;
      y = r.bottom;
    }
    onDayMenu(day, { x, y });
  }


  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateEdges();
    el.addEventListener("scroll", updateEdges, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateEdges) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      ro?.disconnect();
    };
  }, [updateEdges, first, last]);

  // Centre the selected day when it CHANGES, and once more when its card
  // finally appears (the block around today's day may still be loading).
  // Loading a different block without changing the day never re-centres.
  const pendingCenter = useRef(true);
  useEffect(() => {
    pendingCenter.current = true;
  }, [selected, centerOn]);
  useEffect(() => {
    if (!pendingCenter.current) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const card = scroller.querySelector<HTMLElement>(`[data-day="${selected}"]`);
    if (!card) return;
    const left = card.offsetLeft - (scroller.clientWidth - card.offsetWidth) / 2;
    scroller.scrollTo({ left, behavior: firstCenter.current ? "auto" : "smooth" });
    firstCenter.current = false;
    pendingCenter.current = false;
  }, [selected, first, last, centerOn]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      if (!el) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const goingRight = e.deltaY > 0;
      const canMove = goingRight ? el.scrollLeft < max - 1 : el.scrollLeft > 1;
      if (!canMove) return;
      e.preventDefault();
      stopMomentum();
      el.scrollLeft += e.deltaY;
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [stopMomentum]);

  useEffect(() => stopMomentum, [stopMomentum]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = scrollerRef.current;
    if (!el) return;

    stopMomentum();
    suppressClick.current = false;

    const startX = e.clientX;
    const startScroll = el.scrollLeft;
    let moved = false;
    let lastX = startX;
    let lastT = performance.now();
    let velocity = 0;

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) > 5) {
        moved = true;
        setDragging(true);
      }
      if (!moved) return;
      el.scrollLeft = startScroll - dx;
      const now = performance.now();
      const dt = now - lastT;
      if (dt > 0) velocity = 0.7 * velocity + 0.3 * ((lastX - ev.clientX) / dt);
      lastX = ev.clientX;
      lastT = now;
    };

    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!moved) return;
      suppressClick.current = true;
      setDragging(false);
      if (performance.now() - lastT > 80 || Math.abs(velocity) < 0.05) return;
      const step = () => {
        velocity *= 0.94;
        if (Math.abs(velocity) < 0.02) {
          momentumRef.current = null;
          return;
        }
        const before = el.scrollLeft;
        el.scrollLeft += velocity * 16;
        if (el.scrollLeft === before) {
          momentumRef.current = null;
          return;
        }
        momentumRef.current = requestAnimationFrame(step);
      };
      momentumRef.current = requestAnimationFrame(step);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function handleClickCapture(e: React.MouseEvent) {
    if (suppressClick.current) {
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function scrollByPage(dir: -1 | 1) {
    const el = scrollerRef.current;
    if (!el) return;
    stopMomentum();
    el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: "smooth" });
  }

  // ← → move one day; at the edge of the loaded block the parent loads the next one.
  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSelect(Math.max(1, selected - 1));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onSelect(Math.min(total, selected + 1));
    }
  }

  const days = useMemo(() => Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i), [first, last]);

  return (
    <div className="relative" onKeyDown={handleKeyDown}>
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-gray-950 to-transparent transition-opacity duration-200 ${edges.left ? "opacity-100" : "opacity-0"
          }`}
      />
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-gray-950 to-transparent transition-opacity duration-200 ${edges.right ? "opacity-100" : "opacity-0"
          }`}
      />

      <button
        type="button"
        onClick={() => scrollByPage(-1)}
        aria-label="Scroll days left"
        tabIndex={-1}
        className={`absolute left-1 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-gray-900/95 text-gray-200 shadow-lg shadow-black/40 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD] sm:flex ${edges.left ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
      >
        <Ico name="left" size={16} />
      </button>
      <button
        type="button"
        onClick={() => scrollByPage(1)}
        aria-label="Scroll days right"
        tabIndex={-1}
        className={`absolute right-1 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-gray-900/95 text-gray-200 shadow-lg shadow-black/40 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD] sm:flex ${edges.right ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
      >
        <Ico name="right" size={16} />
      </button>

      <div
        ref={scrollerRef}
        dir="ltr"
        role="group"
        aria-label="Cycle days"
        onPointerDown={handlePointerDown}
        onClickCapture={handleClickCapture}
        className={`relative flex gap-2 overflow-x-auto overscroll-x-contain px-1 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${dragging ? "cursor-grabbing select-none" : "cursor-grab"
          }`}
      >
        {/* Previous block — only when there is something before the loaded days */}
        {hasPrev && (
          <BlockCard
            dir="prev"
            from={Math.max(1, blockStart(first - 1))}
            to={first - 1}
            loading={loadingDir === "prev"}
            disabled={loadingDir !== null}
            onClick={onLoadPrev}
          />
        )}

        {days.map((day) => {
          const isSelected = day === selected;
          const hasWorkout = programmed.has(day);
          const isRestDay = !!restDays?.has(day);
          const isToday = todayDay === day;
          const iso = startDate ? dayNumberToIso(startDate, day) : "";
          const j = iso ? isoToJalali(iso) : null;
          const monthLabel = j ? jalaliMonthName(j.jm) : "";
          const weekday = formatWeekday(iso);
          const fullDate = j ? `Day ${day}, ${j.jd} ${jalaliMonthName(j.jm)} ${j.jy}, ${weekday}` : `Day ${day}`;
          return (
            <button
              onPointerDown={(e) => startPress(e, day)}
              onPointerMove={movePress}
              onPointerUp={cancelPress}
              onPointerCancel={cancelPress}
              onPointerLeave={cancelPress}
              onContextMenu={(e) => openMenuFromEvent(e, day)}
              onClick={() => {
                if (longPressed.current) { longPressed.current = false; return; } // the lift after a long-press
                onSelect(day);
              }}
              key={day}
              type="button"
              data-day={day}
              draggable={false}
              aria-pressed={isSelected}
              aria-label={`${fullDate}${isToday ? ", today" : ""}${isRestDay ? ", rest day" : hasWorkout ? ", programmed" : ", empty"}`}
              className={`relative flex min-w-[72px] shrink-0 flex-col items-center rounded-2xl border px-3 py-3 text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/60 ${isSelected
                ? "border-[#B4E3BD] bg-[#B4E3BD] text-black shadow-[0_8px_25px_rgba(180,227,189,0.18)]"
                : isToday
                  ? "border-[#B4E3BD]/70 bg-[#B4E3BD]/10 text-white ring-1 ring-inset ring-[#B4E3BD]/30 hover:bg-[#B4E3BD]/15"
                  : "border-gray-800 bg-gray-900/80 text-gray-300 hover:border-[#B4E3BD]/50 hover:bg-gray-800"
                } ${onDayMenu ? "select-none [-webkit-touch-callout:none]" : ""} ${menuDay === day ? "ring-2 ring-[#B4E3BD]/50" : ""}`}
            >
              {isToday && (
                <span
                  className={`absolute -top-1.5 end-1 rounded-full px-1.5 py-px text-[8px] font-bold uppercase tracking-wide ${isSelected ? "bg-black text-[#B4E3BD]" : "bg-[#B4E3BD] text-black"
                    }`}
                >
                  Today
                </span>
              )}
              <span
                className={`max-w-full truncate text-[10px] font-semibold leading-none ${isSelected ? "opacity-70" : isToday ? "text-[#B4E3BD]" : "opacity-60"
                  }`}
              >
                {j ? monthLabel : `Day ${day}`}
              </span>
              <span className="mt-1 text-xl font-bold leading-none tabular-nums">
                {j ? j.jd : day}
              </span>
              {weekday && (
                <span className="mt-1 text-[10px] font-semibold leading-none opacity-70">
                  {weekday.slice(0, 3)}
                </span>
              )}
              {isRestDay ? (
                <Ico
                  name="moon"
                  size={11}
                  className={`mt-1.5 ${isSelected ? "text-black/70" : "text-[#B4E3BD]"}`}
                />
              ) : (
                <span
                  className={`mt-2 h-1.5 w-1.5 rounded-full ${hasWorkout ? (isSelected ? "bg-black/60" : "bg-[#B4E3BD]") : "bg-transparent ring-1 ring-inset ring-gray-700"
                    }`}
                />
              )}
            </button>
          );
        })}

        {/* Next block — only when the cycle continues after the loaded days */}
        {hasNext && (
          <BlockCard
            dir="next"
            from={last + 1}
            to={Math.min(total, blockStart(last + 1) + BLOCK_DAYS - 1)}
            loading={loadingDir === "next"}
            disabled={loadingDir !== null}
            onClick={onLoadNext}
          />
        )}

        {/* Coaches can lengthen the cycle — only offered at its very end */}
        {!hasNext && onAddDays && (
          <button
            type="button"
            onClick={onAddDays}
            draggable={false}
            className="flex min-w-[68px] shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-gray-700 px-3 py-3 text-gray-500 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD]"
          >
            <Ico name="plus" size={16} />
            <span className="mt-1 text-[10px] font-semibold">{ADD_DAYS_STEP} days</span>
          </button>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Small shared UI
// ─────────────────────────────────────────────

const inputClasses =
  "w-full rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-sm text-white placeholder:text-gray-600 outline-none transition-colors focus:border-[#B4E3BD]";

function GhostButton({
  children,
  onClick,
  disabled,
  danger,
  className = "",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${danger
        ? "border-red-900/50 text-red-400/90 hover:border-red-500/60 hover:bg-red-950/30"
        : "border-gray-800 text-gray-300 hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD]"
        } ${className}`}
    >
      {children}
    </button>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled,
  className = "",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full bg-[#B4E3BD] px-5 py-2.5 text-sm font-semibold text-black transition-all hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

function sectionTag(s: any): string {
  if (s.type === "conditioning") return s.format ? String(s.format).replace("_", " ") : "Conditioning";
  if (s.type === "single") return "Single";
  if (s.type === "complex") return "Complex";
  return "Notes";
}

function RestDayCard({
  isCoach,
  busy,
  onChange,
  onRemove,
}: {
  isCoach: boolean;
  busy: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-[#B4E3BD]/20 bg-gradient-to-br from-[#16201a] via-gray-900 to-gray-950 px-6 py-12 text-center sm:py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#B4E3BD]/10 blur-3xl"
      />
      <span className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#B4E3BD]/30 bg-[#B4E3BD]/10 text-[#B4E3BD]">
        <Ico name="moon" size={28} />
      </span>
      <h3 className="relative mt-5 text-3xl font-black tracking-tight text-white">Rest day</h3>
      <p className="relative mx-auto mt-2 max-w-xs text-sm leading-relaxed text-gray-400">
        No training today. Recover, hydrate and sleep well — see you at the next session.
      </p>

      {isCoach && (
        <div className="relative mt-7 flex flex-wrap items-center justify-center gap-2">
          <GhostButton onClick={onChange} disabled={busy}>
            <Ico name="pencil" size={13} />
            Change to workout
          </GhostButton>
          <GhostButton danger onClick={onRemove} disabled={busy}>
            <Ico name="trash" size={13} />
            Remove rest day
          </GhostButton>
        </div>
      )}
    </div>
  );
}

function SectionBlock({ section }: { section: any }) {
  const isStructured = section.type && section.type !== "text";
  let lines: string[] = [];
  if (isStructured) {
    try {
      lines = formatSection(section);
    } catch {
      lines = section.content ? section.content.split("\n") : [];
    }
  } else {
    lines = section.content ? section.content.split("\n") : [];
  }

  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-950/50 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-bold text-[#B4E3BD]">{section.label || "Section"}</p>
        <span className="shrink-0 rounded-full border border-[#B4E3BD]/25 bg-[#B4E3BD]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#B4E3BD]">
          {sectionTag(section)}
        </span>
      </div>
      {lines.length > 0 ? (
        <div className="whitespace-pre-wrap text-sm leading-6 text-gray-300">
          {lines.map((line, i) => (
            <p key={i} className={i === 0 && isStructured ? "font-semibold text-white" : ""}>
              {line || "\u00A0"}
            </p>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-600">No details.</p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Roles, toast and the athlete context menu
// ─────────────────────────────────────────────

type Role = "member" | "coach" | "admin";

const ROLE_META: Record<
  Role,
  { label: string; plural: string; text: string; bg: string; border: string; hover: string; dot: string }
> = {
  member: {
    label: "Member",
    plural: "Members",
    text: "text-emerald-300",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/30",
    hover: "hover:bg-emerald-500/20 focus-visible:bg-emerald-500/20",
    dot: "bg-emerald-400",
  },
  coach: {
    label: "Coach",
    plural: "Coaches",
    text: "text-amber-300",
    bg: "bg-amber-400/10",
    border: "border-amber-400/30",
    hover: "hover:bg-amber-400/20 focus-visible:bg-amber-400/20",
    dot: "bg-amber-400",
  },
  admin: {
    label: "Admin",
    plural: "Admins",
    text: "text-red-400",
    bg: "bg-red-500/10",
    border: "border-red-500/30",
    hover: "hover:bg-red-500/20 focus-visible:bg-red-500/20",
    dot: "bg-red-400",
  },
};

/** Typing one of these in the athlete search filters by role (the backend understands them too). */
const ROLE_KEYWORDS: Record<string, Role> = {
  member: "member",
  members: "member",
  coach: "coach",
  coaches: "coach",
  admin: "admin",
  admins: "admin",
};

function keywordRole(query: string): Role | null {
  for (const tok of query.toLowerCase().split(/\s+/)) {
    if (ROLE_KEYWORDS[tok]) return ROLE_KEYWORDS[tok];
  }
  return null;
}

function stripRoleKeywords(query: string): string {
  return query
    .split(/\s+/)
    .filter((tok) => tok && !ROLE_KEYWORDS[tok.toLowerCase()])
    .join(" ");
}

function RoleBadge({ role }: { role: Role }) {
  const m = ROLE_META[role];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${m.text} ${m.bg} ${m.border}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  );
}

type ToastData = { id: number; kind: "success" | "error"; text: string };

function ToastView({ toast, onClose }: { toast: ToastData; onClose: () => void }) {
  const ok = toast.kind === "success";
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[300] flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-medium shadow-2xl shadow-black/50 backdrop-blur-xl animate-[fadeIn_0.2s_ease-out] ${ok
          ? "border-[#B4E3BD]/30 bg-[#0f1a13]/95 text-[#B4E3BD]"
          : "border-red-900/60 bg-[#1c0f0f]/95 text-red-300"
          }`}
      >
        <Ico name={ok ? "check" : "alert"} size={16} stroke={2.4} className="shrink-0" />
        <span className="min-w-0">{toast.text}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss"
          className="shrink-0 rounded-full p-1 opacity-60 transition hover:opacity-100"
        >
          <Ico name="x" size={14} />
        </button>
      </div>
    </div>,
    document.body
  );
}

function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}

type SubKey = "role";
const MENU_W = 248;
const SUB_W = 232;

/**
 * Right-click (or ⋯) menu for one athlete.
 *   - "Assign cycle" → opens the assign-cycle modal (cycle + starting date)
 *   - "Change role" → green Member / gold Coach / red Admin rows (Admin only for admins)
 */
function AthleteContextMenu({
  athlete,
  anchor,
  actor,
  onClose,
  onRoleChanged,
  onAssignCycle,
  notify,
}: {
  athlete: Athlete;
  anchor: { x: number; y: number };
  actor: CurrentUser;
  onClose: () => void;
  onRoleChanged: (id: number, role: Role) => void;
  onAssignCycle: (athlete: Athlete) => void;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subRef = useRef<SubKey | null>(null);

  const [layout, setLayout] = useState<{
    left: number;
    top: number;
    flip: boolean;
    up: boolean;
    compact: boolean;
  } | null>(null);
  const [sub, setSub] = useState<SubKey | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  subRef.current = sub;

  const displayName = athlete.full_name || athlete.username;
  const firstName = displayName.split(" ")[0];
  const isMember = athlete.role === "member";
  const actorIsAdmin = actor.role === "admin";
  const roleBlockedReason =
    actor.id === athlete.id
      ? "You can't change your own role"
      : !actorIsAdmin && athlete.role === "admin"
        ? "Only admins can change an admin's role"
        : null;
  const assignableRoles: Role[] = actorIsAdmin ? ["member", "coach", "admin"] : ["member", "coach"];

  // Position: clamp inside the viewport, decide which way sub-menus open.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const m = 8;
    const left = Math.max(m, Math.min(anchor.x, vw - w - m));
    const top = Math.max(m, Math.min(anchor.y, vh - h - m));
    setLayout({
      left,
      top,
      flip: left + w + SUB_W + m > vw,
      up: top > vh * 0.55,
      compact: vw < 560,
    });
    el.focus({ preventScroll: true });
  }, [anchor.x, anchor.y]);

  // Close on outside press, Escape, scroll, resize, blur.
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const t = e.target as HTMLElement | null;
      if (rootRef.current?.contains(t)) return;
      if (t?.closest?.("[data-menu-trigger]")) return; // the ⋯ button toggles by itself
      onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (subRef.current) setSub(null);
      else onClose();
    }
    function onScroll(e: Event) {
      if (rootRef.current?.contains(e.target as Node)) return;
      onClose();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    },
    []
  );

  function openSub(key: SubKey) {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setSub(key);
  }

  function scheduleClose(key: SubKey) {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setSub((cur) => (cur === key ? null : cur)), 220);
  }

  async function changeRole(role: Role) {
    if (busy || role === athlete.role) return;
    setBusy(`r${role}`);
    try {
      await api.patch(`/users/${athlete.id}/role`, { role });
      onRoleChanged(athlete.id, role);
      notify("success", `${firstName} is now ${role === "admin" ? "an" : "a"} ${ROLE_META[role].label.toLowerCase()}`);
      onClose();
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not change the role."));
      setBusy(null);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const root = rootRef.current;
    if (!root) return;
    const level = sub ? "sub" : "top";
    const items = Array.from(
      root.querySelectorAll<HTMLElement>(`[data-level="${level}"]:not([disabled])`)
    );
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);

    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "ArrowRight" && !sub) {
      const key = (document.activeElement as HTMLElement | null)?.dataset.sub as SubKey | undefined;
      if (key) {
        e.preventDefault();
        setSub(key);
        requestAnimationFrame(() =>
          root.querySelector<HTMLElement>('[data-level="sub"]:not([disabled])')?.focus()
        );
      }
    } else if (e.key === "ArrowLeft" && sub) {
      e.preventDefault();
      const key = sub;
      setSub(null);
      root.querySelector<HTMLElement>(`[data-sub="${key}"]`)?.focus();
    }
  }

  const compact = layout?.compact ?? false;
  const subWrapClass = compact
    ? "mt-1"
    : `absolute ${layout?.flip ? "right-full pr-1.5" : "left-full pl-1.5"} ${layout?.up ? "bottom-0" : "top-0"}`;
  const subPanelClass = compact
    ? "ml-3 space-y-1 border-l border-white/10 pl-2"
    : "w-[232px] space-y-1 rounded-2xl border border-white/10 bg-[#141414] p-1.5 shadow-2xl shadow-black/60";

  const parentBase =
    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium outline-none transition disabled:cursor-not-allowed disabled:opacity-45";

  const menu = (
    <div
      ref={rootRef}
      dir="ltr"
      role="menu"
      aria-label={`Actions for ${displayName}`}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: layout?.left ?? anchor.x,
        top: layout?.top ?? anchor.y,
        visibility: layout ? "visible" : "hidden",
      }}
      className="fixed z-[200] w-[248px] rounded-2xl border border-white/10 bg-[#141414]/95 p-1.5 shadow-2xl shadow-black/60 outline-none backdrop-blur-xl animate-[fadeIn_0.12s_ease-out]"
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-3 pb-2.5 pt-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-xs font-bold text-[#B4E3BD]">
          {(athlete.full_name?.trim() || athlete.username).slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{displayName}</p>
          <p className="truncate text-[11px] text-gray-500">@{athlete.username}</p>
        </div>
      </div>
      <div className="mx-2 mb-1.5 h-px bg-white/10" />

      {/* Assign cycle */}
      <button
        type="button"
        role="menuitem"
        data-level="top"
        disabled={!isMember}
        onClick={() => {
          onClose();
          onAssignCycle(athlete);
        }}
        className={`${parentBase} text-gray-200 hover:bg-white/5 focus-visible:bg-white/5`}
      >
        <Ico name="cycles" size={17} className="shrink-0 text-[#B4E3BD]" />
        <span className="min-w-0 flex-1">
          <span className="block">Assign cycle</span>
          {!isMember && (
            <span className="block text-[11px] font-normal text-gray-500">
              {ROLE_META[athlete.role].plural} already see every cycle
            </span>
          )}
        </span>
        <Ico name="right" size={15} className="shrink-0 text-gray-500" />
      </button>

      {/* Change role */}
      <div
        className="relative"
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse" && !roleBlockedReason) openSub("role");
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") scheduleClose("role");
        }}
      >
        <button
          type="button"
          role="menuitem"
          data-level="top"
          data-sub="role"
          disabled={roleBlockedReason !== null}
          title={roleBlockedReason ?? undefined}
          aria-haspopup="menu"
          aria-expanded={sub === "role"}
          onClick={() => setSub((cur) => (compact && cur === "role" ? null : "role"))}
          className={`${parentBase} ${sub === "role" ? "bg-white/5 text-white" : "text-gray-200 hover:bg-white/5 focus-visible:bg-white/5"
            }`}
        >
          <Ico name="shield" size={17} className="shrink-0 text-[#B4E3BD]" />
          <span className="min-w-0 flex-1">
            <span className="block">Change role</span>
            {roleBlockedReason && (
              <span className="block text-[11px] font-normal text-gray-500">{roleBlockedReason}</span>
            )}
          </span>
          <Ico
            name="right"
            size={15}
            className={`shrink-0 text-gray-500 transition-transform ${compact && sub === "role" ? "rotate-90" : ""}`}
          />
        </button>

        {sub === "role" && !roleBlockedReason && (
          <div role="menu" aria-label="Roles" className={subWrapClass}>
            <div className={subPanelClass}>
              <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold text-gray-500">
                Currently {ROLE_META[athlete.role].label.toLowerCase()}
              </p>
              {assignableRoles.map((r) => {
                const m = ROLE_META[r];
                const current = r === athlete.role;
                const isBusy = busy === `r${r}`;
                return (
                  <button
                    key={r}
                    type="button"
                    role="menuitemradio"
                    aria-checked={current}
                    data-level="sub"
                    disabled={current || busy !== null}
                    onClick={() => changeRole(r)}
                    className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold outline-none transition disabled:cursor-default ${m.bg} ${m.text} ${m.border} ${current ? "" : m.hover
                      }`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${m.dot}`} />
                    <span className="min-w-0 flex-1">{m.label}</span>
                    {isBusy ? (
                      <Spinner />
                    ) : current ? (
                      <span className="flex items-center gap-1 text-[11px] font-medium opacity-80">
                        <Ico name="check" size={13} stroke={2.6} />
                        Current
                      </span>
                    ) : null}
                  </button>
                );
              })}
              {!actorIsAdmin && (
                <p className="px-3 pb-1 pt-1.5 text-[11px] leading-relaxed text-gray-600">
                  Only admins can promote to admin.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(menu, document.body);
}

// ─────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────

export default function DashboardPage() {
  const locale = useLocale();
  const router = useRouter();

  // The dashboard is English-only for now, so always open it under /en.
  useEffect(() => {
    if (locale !== "en") router.replace("/dashboard", { locale: "en" });
  }, [locale, router]);

  const t = useTranslations("dashboardPage");

  // Auth gate — everyone gets role="member" by default, so "logged in" is the bar.
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [recordsModalOpen, setRecordsModalOpen] = useState(false);
  const [recordsFor, setRecordsFor] = useState<Athlete | null>(null);
  useBodyScrollLock(recordsFor !== null);

  // Context menu + toast
  const [menu, setMenu] = useState<{ athlete: Athlete; x: number; y: number } | null>(null);
  const menuTriggerRef = useRef<HTMLElement | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const notify = useCallback((kind: "success" | "error", text: string) => {
    setToast({ id: Date.now(), kind, text });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(timer);
  }, [toast]);
  const closeMenu = useCallback(() => {
    menuTriggerRef.current?.focus({ preventScroll: true });
    menuTriggerRef.current = null;
    setMenu(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((user) => {
      if (cancelled) return;
      setAuthChecked(true);
      if (!user) {
        router.push("/login");
        return;
      }
      setCurrentUser(user);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const isCoach = currentUser?.role === "coach" || currentUser?.role === "admin";
  const notif = useNotifications(!!currentUser);
  const dms = useDirectMessages(!!currentUser, currentUser?.id ?? null);
  // ─── View switching ───────────────────────────────────────────────
  const [dashboardView, setDashboardView] = useState<DashboardView>("home");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // ─── Training cycles state ────────────────────────────────────────
  const [cycles, setCycles] = useState<TrainingCycle[]>([]);
  const [cyclesLoading, setCyclesLoading] = useState(false);
  const [selectedCycleId, setSelectedCycleId] = useState<number | null>(null);
  const [cycleDayCount, setCycleDayCount] = useState(30);
  const [cycleWorkouts, setCycleWorkouts] = useState<Record<number, CycleWorkout>>({});
  const [loadingCycleWorkouts, setLoadingCycleWorkouts] = useState(false);
  const [cycleLoadError, setCycleLoadError] = useState<string | null>(null);
  const [cycleError, setCycleError] = useState<string | null>(null);
  const [selectedDayNumber, setSelectedDayNumber] = useState(1);
  const [cycleCreating, setCycleCreating] = useState(false);
  const [cycleDraftName, setCycleDraftName] = useState("");
  const [cycleRenaming, setCycleRenaming] = useState(false);
  const [cycleRenameValue, setCycleRenameValue] = useState("");
  const [confirmDeleteCycle, setConfirmDeleteCycle] = useState(false);
  const [win, setWin] = useState({ from: 1, to: BLOCK_DAYS });        // days currently loaded
  const [blockLoading, setBlockLoading] = useState<"prev" | "next" | null>(null);
  const blockBusy = useRef(false);
  const jumpRef = useRef<{ cycleId: number; day: number; athletes: boolean } | null>(null);
  const [focusComment, setFocusComment] = useState<{ workoutId: number; commentId: number; nonce: number } | null>(null);
  const activeCycleRef = useRef<number | null>(null);
  activeCycleRef.current = selectedCycleId;
  const [confirmDefault, setConfirmDefault] = useState<TrainingCycle | null>(null);
  const [defaultBusy, setDefaultBusy] = useState(false);
  const [dayMenu, setDayMenu] = useState<{ day: number; x: number; y: number } | null>(null);
  const [assignTarget, setAssignTarget] = useState<Athlete | null>(null);
  const [centerTick, setCenterTick] = useState(0);
  const [clipboard, setClipboard] = useState<DayClipboard | null>(null);
  const [confirmDeleteDay, setConfirmDeleteDay] = useState<number | null>(null);
  const [confirmPasteDay, setConfirmPasteDay] = useState<number | null>(null);
  const [dayBusy, setDayBusy] = useState(false);
  const [allProgrammed, setAllProgrammed] = useState<number[] | null>(null);
  const programmedCycleRef = useRef<number | null>(null);
  const [confirmRemoveDays, setConfirmRemoveDays] = useState<{ newCount: number; removing: number } | null>(null);
  const sortedCycles = useMemo(() => [...cycles].sort((a, b) => b.id - a.id), [cycles]);
  const selectedCycle = cycles.find((c) => c.id === selectedCycleId) ?? null;
  const selectedCycleWorkout: CycleWorkout | null = cycleWorkouts[selectedDayNumber] ?? null;
  const programmedDays = useMemo(
    () => new Set(Object.keys(cycleWorkouts).map(Number)),
    [cycleWorkouts]
  );
  const restDaySet = useMemo(
    () => new Set(Object.values(cycleWorkouts).filter((w) => w.is_rest_day).map((w) => w.day_number)),
    [cycleWorkouts]
  );

  // ─── "Today" in the day slider ────────────────────────────────────
  // Computed once per page load; a tab left open across midnight keeps
  // highlighting the day it opened on, which is fine for a training log.
  const todayIso = useMemo(() => todayLocalIso(), []);

  /** The day number `today` falls on inside `cycle`, or null if today is outside the cycle's range (or it has no start date). Used for the "Today" badge/styling — never clamped. */
  const cycleTodayDay = useCallback(
    (cycle: Pick<TrainingCycle, "start_date" | "day_count"> | null | undefined): number | null => {
      if (!cycle?.start_date) return null;
      const diff = daysBetweenIso(cycle.start_date, todayIso);
      if (Number.isNaN(diff)) return null;
      const day = diff + 1;
      return day >= 1 && day <= cycle.day_count ? day : null;
    },
    [todayIso]
  );

  /** Day to land on when opening a cycle: today's day if inside the cycle, else the nearest edge (day 1 if the cycle hasn't started, the last day if it's over). */
  const cycleOpenDay = useCallback(
    (cycle: Pick<TrainingCycle, "start_date" | "day_count"> | null | undefined): number => {
      if (!cycle?.start_date) return 1;
      const diff = daysBetweenIso(cycle.start_date, todayIso);
      if (Number.isNaN(diff)) return 1;
      return Math.min(Math.max(diff + 1, 1), Math.max(cycle.day_count, 1));
    },
    [todayIso]
  );

  const todayDayNumber = useMemo(() => cycleTodayDay(selectedCycle), [cycleTodayDay, selectedCycle]);

  // Keep the clipboard when the page is refreshed (this browser tab only).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("fd.dayClipboard");
      if (raw) setClipboard(JSON.parse(raw));
    } catch {
      /* storage blocked or corrupt — start empty */
    }
  }, []);
  useEffect(() => {
    try {
      if (clipboard) sessionStorage.setItem("fd.dayClipboard", JSON.stringify(clipboard));
      else sessionStorage.removeItem("fd.dayClipboard");
    } catch {
      /* ignore */
    }
  }, [clipboard]);

  // Load cycles once (newest first, matching the order of the pills).
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    (async () => {
      setCyclesLoading(true);
      try {
        const data = await fetchCycles(currentUser.role === "coach" || currentUser.role === "admin");
        if (cancelled) return;
        setCycles(data);
        if (data.length > 0) {
          const initial = data.find((c) => c.is_default) ?? [...data].sort((a, b) => b.id - a.id)[0];
          setSelectedCycleId(initial.id);
          setCycleDayCount(initial.day_count);
          setSelectedDayNumber(cycleOpenDay(initial));
        }
      } catch {
        /* the empty state covers this */
      } finally {
        if (!cancelled) setCyclesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  // Load the workouts of the selected cycle.
  // True count for the WHOLE cycle, independent of which days are loaded.
  useEffect(() => {
    if (!selectedCycleId) {
      setAllProgrammed(null);
      return;
    }
    if (programmedCycleRef.current !== selectedCycleId) {
      programmedCycleRef.current = selectedCycleId;
      setAllProgrammed(null);
    }
    let cancelled = false;
    api
      .get<{ days: number[] }>(`/cycles/${selectedCycleId}/programmed-days`)
      .then((r) => {
        if (!cancelled) setAllProgrammed(r.days);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [selectedCycleId, cycleWorkouts, cycleDayCount]);

  useEffect(() => {
    if (!selectedCycleId) return;
    let cancelled = false;
    const jump = jumpRef.current?.cycleId === selectedCycleId ? jumpRef.current : null;
    // Open on today's workout (or the nearest edge of the cycle) when no
    // explicit jump (e.g. a notification) asked for a specific day.
    const targetDay = jump
      ? Math.min(Math.max(1, jump.day), Math.max(1, cycleDayCount))
      : cycleOpenDay(selectedCycle);
    const from = blockStart(targetDay);
    const to = Math.min(cycleDayCount, from + BLOCK_DAYS - 1);
    setWin({ from, to });
    setSelectedDayNumber(targetDay);
    (async () => {
      setLoadingCycleWorkouts(true);
      setCycleLoadError(null);
      try {
        const data = await fetchCycleWorkouts(selectedCycleId, from, to);
        if (cancelled) return;
        const map: Record<number, CycleWorkout> = {};
        for (const w of data) map[w.day_number] = w;
        setCycleWorkouts(map);
        if (jump) {
          jumpRef.current = null;
          setSelectedDayNumber(Math.min(jump.day, cycleDayCount));
          if (jump.athletes && isCoach) setCycleAthletesModalOpen(true);
        }
      } catch (err) {
        if (!cancelled) setCycleLoadError(getErrorMessage(err, "Failed to load cycle workouts"));
      } finally {
        if (!cancelled) setLoadingCycleWorkouts(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCycleId]);


  function handleLogout() {
    clearTokens();
    setCurrentUser(null);
    router.push("/login");
  }

  // ─── Edit state (draft lives separately so Cancel is free) ────────
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<Workout | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sectionBuilderOpen, setSectionBuilderOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<StructuredSection | null>(null);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [cycleAthletesModalOpen, setCycleAthletesModalOpen] = useState(false);
  const [logTarget, setLogTarget] = useState<{ athleteId: number; workoutId: number } | null>(null);
  const [confirmRemoveSection, setConfirmRemoveSection] = useState<string | null>(null);
  const [confirmDeleteWorkout, setConfirmDeleteWorkout] = useState(false);
  const [appendOpen, setAppendOpen] = useState(false);

  function cancelEditing() {
    setIsEditing(false);
    setDraft(null);
    setSaveError(null);
  }

  function updateDraftField<K extends keyof Workout>(key: K, value: Workout[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function addStructuredSections(sections: StructuredSection[]) {
    setDraft((prev) => (prev ? { ...prev, sections: [...prev.sections, ...sections] } : prev));
  }

  function editStructuredSection(section: StructuredSection) {
    setDraft((prev) =>
      prev
        ? { ...prev, sections: prev.sections.map((s) => (s.id === section.id ? section : s)) }
        : prev
    );
  }

  function moveSection(index: number, dir: -1 | 1) {
    setDraft((prev) => {
      if (!prev) return prev;
      const j = index + dir;
      if (j < 0 || j >= prev.sections.length) return prev;
      const next = [...prev.sections];
      [next[index], next[j]] = [next[j], next[index]];
      return { ...prev, sections: next };
    });
  }

  function executeRemoveSection() {
    if (!confirmRemoveSection) return;
    setDraft((prev) =>
      prev ? { ...prev, sections: prev.sections.filter((s) => s.id !== confirmRemoveSection) } : prev
    );
    setConfirmRemoveSection(null);
  }

  function startCycleEditing() {
    setSaveError(null);
    // A rest day has no content to edit — "Change to workout" starts from a blank draft.
    setDraft(
      selectedCycleWorkout && !selectedCycleWorkout.is_rest_day
        ? {
          title: selectedCycleWorkout.title,
          coachName: selectedCycleWorkout.coach_name ?? undefined,
          sections: JSON.parse(JSON.stringify(selectedCycleWorkout.sections)),
        }
        : { title: "", coachName: undefined, sections: [] }
    );
    setIsEditing(true);
  }

  async function saveCycleDraft() {
    if (!draft || !selectedCycleId) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await persistCycleWorkout(selectedCycleId, selectedDayNumber, {
        ...draft,
        title: draft.title.trim() || "Untitled workout",
        isRestDay: false,
      });
      setCycleWorkouts((prev) => ({ ...prev, [saved.day_number]: saved }));
      setIsEditing(false);
      setDraft(null);
    } catch (err) {
      setSaveError(getErrorMessage(err, "Failed to save workout"));
    } finally {
      setSaving(false);
    }
  }

  async function deleteWorkout() {
    setConfirmDeleteWorkout(false);
    if (!selectedCycleId) return;
    setSaving(true);
    setSaveError(null);
    try {
      await deleteCycleWorkoutRemote(selectedCycleId, selectedDayNumber);
      setCycleWorkouts((prev) => {
        const next = { ...prev };
        delete next[selectedDayNumber];
        return next;
      });
      setIsEditing(false);
      setDraft(null);
    } catch (err) {
      setSaveError(getErrorMessage(err, "Failed to delete workout. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  async function addRestDay() {
    if (!selectedCycleId || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await persistCycleWorkout(selectedCycleId, selectedDayNumber, {
        title: "Rest Day",
        sections: [],
        isRestDay: true,
      });
      setCycleWorkouts((prev) => ({ ...prev, [saved.day_number]: saved }));
      notify("success", `Day ${selectedDayNumber} is now a rest day`);
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not set the rest day."));
    } finally {
      setSaving(false);
    }
  }

  // ─── Cycle actions ────────────────────────────────────────────────

  /** Load the previous / next 30-day block and merge it in. Returns true on success. */
  async function loadBlock(direction: "prev" | "next", totalOverride?: number): Promise<boolean> {
    if (!selectedCycleId || blockBusy.current) return false;
    const total = totalOverride ?? cycleDayCount;
    let from: number;
    let to: number;
    if (direction === "next") {
      if (win.to >= total) return false;
      from = win.to + 1;
      to = Math.min(total, blockStart(from) + BLOCK_DAYS - 1);
    } else {
      if (win.from <= 1) return false;
      to = win.from - 1;
      from = Math.max(1, blockStart(to));
    }

    const cycleId = selectedCycleId;
    blockBusy.current = true;
    setBlockLoading(direction);
    setCycleError(null);
    try {
      const data = await fetchCycleWorkouts(cycleId, from, to);
      if (activeCycleRef.current !== cycleId) return false; // user switched cycles meanwhile
      setCycleWorkouts((prev) => {
        const next = { ...prev };
        for (const w of data) next[w.day_number] = w;
        return next;
      });
      setWin((prev) => (direction === "next" ? { ...prev, to } : { ...prev, from }));
      return true;
    } catch (err) {
      if (activeCycleRef.current === cycleId) {
        setCycleError(getErrorMessage(err, `Could not load days ${from}–${to}.`));
      }
      return false;
    } finally {
      blockBusy.current = false;
      setBlockLoading(null);
    }
  }

  function handleSelectCycle(cycle: TrainingCycle) {
    if (cycle.id === selectedCycleId) return;
    setSelectedCycleId(cycle.id);
    setCycleDayCount(cycle.day_count);
    setSelectedDayNumber(cycleOpenDay(cycle));
    setCycleWorkouts({});
    setCycleRenaming(false);
    setCycleError(null);
    cancelEditing();
  }


  async function handleSelectDay(day: number) {
    if (day === selectedDayNumber || day < 1 || day > cycleDayCount) return;
    // Stepping past the loaded days (arrows / ← →) loads that block first, so the
    // day never shows "no workout" just because it was not fetched yet.
    if (day > win.to) {
      if (!(await loadBlock("next"))) return;
    } else if (day < win.from) {
      if (!(await loadBlock("prev"))) return;
    }
    setSelectedDayNumber(day);
    cancelEditing();
  }

  async function handleCreateCycle() {
    const name = cycleDraftName.trim();
    if (!name) return;
    setCycleError(null);
    try {
      const created = await createCycle(name);
      setCycles((prev) => [created, ...prev]);
      setSelectedCycleId(created.id);
      setCycleDayCount(created.day_count);
      setSelectedDayNumber(1);
      setCycleWorkouts({});
      setCycleDraftName("");
      setCycleCreating(false);
      cancelEditing();
    } catch (err) {
      setCycleError(getErrorMessage(err, "Could not create the cycle."));
    }
  }

  async function handleRenameCycle() {
    const name = cycleRenameValue.trim();
    if (!selectedCycle || !name) return;
    setCycleError(null);
    try {
      const updated = await updateCycle(selectedCycle.id, { name });
      setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setCycleRenaming(false);
    } catch (err) {
      setCycleError(getErrorMessage(err, "Could not rename the cycle."));
    }
  }

  async function handleDeleteCycle() {
    setConfirmDeleteCycle(false);
    if (!selectedCycle) return;
    const id = selectedCycle.id;
    setCycleError(null);
    try {
      await deleteCycle(id);
      const remaining = cycles.filter((c) => c.id !== id);
      setCycles(remaining);
      if (remaining.length > 0) {
        const next = [...remaining].sort((a, b) => b.id - a.id)[0];
        setSelectedCycleId(next.id);
        setCycleDayCount(next.day_count);
        setSelectedDayNumber(cycleOpenDay(next));
      } else {
        setSelectedCycleId(null);
        setCycleDayCount(30);
        setSelectedDayNumber(1);
      }
      setCycleWorkouts({});
      cancelEditing();
    } catch (err) {
      setCycleError(getErrorMessage(err, "Could not delete the cycle."));
    }
  }

  async function handleAddDays() {
    if (!selectedCycle) return;
    setCycleError(null);
    const wasAtEnd = win.to >= selectedCycle.day_count;
    try {
      const updated = await updateCycle(selectedCycle.id, {
        day_count: Math.min(selectedCycle.day_count + ADD_DAYS_STEP, 999),
      });
      if (updated.day_count === selectedCycle.day_count) {
        notify("error", "A cycle can have at most 999 days.");
        return;
      }
      setCycleDayCount(updated.day_count);
      setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      // The coach was looking at the end — show the new block right away.
      if (wasAtEnd) await loadBlock("next", updated.day_count);
    } catch (err) {
      setCycleError(getErrorMessage(err, "Could not add days."));
    }
  }

  function handleRemoveDays() {
    if (!selectedCycle) return;
    if (isEditing) {
      notify("error", "Save or cancel the workout you're editing first.");
      return;
    }
    const newCount = Math.max(BLOCK_DAYS, selectedCycle.day_count - ADD_DAYS_STEP);
    if (newCount >= selectedCycle.day_count) return;
    setConfirmRemoveDays({
      newCount,
      removing: allProgrammed ? allProgrammed.filter((d) => d > newCount).length : -1,
    });
  }

  async function executeRemoveDays() {
    const target = confirmRemoveDays;
    setConfirmRemoveDays(null);
    if (!selectedCycle || !target) return;
    const newCount = target.newCount;
    setCycleError(null);
    try {
      const updated = await updateCycle(selectedCycle.id, { day_count: newCount });
      setCycleDayCount(updated.day_count);
      setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));

      const nextSelected = Math.min(selectedDayNumber, newCount);
      setSelectedDayNumber(nextSelected);

      if (win.to > newCount) {
        const from = blockStart(nextSelected);
        const to = Math.min(newCount, from + BLOCK_DAYS - 1);
        const data = await fetchCycleWorkouts(selectedCycle.id, from, to);
        if (activeCycleRef.current !== selectedCycle.id) return;
        const map: Record<number, CycleWorkout> = {};
        for (const w of data) map[w.day_number] = w;
        setCycleWorkouts(map);
        setWin({ from, to });
      }
    } catch (err) {
      setCycleError(getErrorMessage(err, "Could not remove days."));
    }
  }


  async function handleConfirmDefault() {
    if (!confirmDefault) return;
    const cycle = confirmDefault;
    const making = !cycle.is_default;
    setConfirmDefault(null);
    setDefaultBusy(true);
    setCycleError(null);
    try {
      if (making) await setDefaultCycle(cycle.id);
      else await clearDefaultCycle(cycle.id);
      // Only one default can exist: making one clears every other.
      setCycles((prev) =>
        prev.map((c) => ({ ...c, is_default: making ? c.id === cycle.id : c.id === cycle.id ? false : c.is_default }))
      );
      notify(
        "success",
        making
          ? `“${cycle.name}” is now the default cycle for everyone`
          : `“${cycle.name}” is no longer the default cycle`
      );
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not change the default cycle."));
    } finally {
      setDefaultBusy(false);
    }
  }

  function openDayMenu(day: number, anchor: { x: number; y: number }) {
    if (!isCoach || isEditing || dayBusy) return;
    setDayMenu({ day, x: anchor.x, y: anchor.y });
  }

  /** Coach action: make `day` today's workout. The cycle's start date shifts
   * so every day gets its new date (for the default cycle this applies to
   * every athlete). */
  async function handleSetDayToday(day: number) {
    if (!selectedCycle || !isCoach || dayBusy) return;
    const cycleId = selectedCycle.id;
    setDayBusy(true);
    setCycleError(null);
    try {
      const updated = await api.post<TrainingCycle>(
        `/cycles/${cycleId}/days/${day}/set-today`,
        { today: todayIso }
      );
      if (activeCycleRef.current !== cycleId) return;
      setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      // The held day is now today — show it (load its block first if needed).
      await handleSelectDay(day);
      setCenterTick((k) => k + 1);
      const dateLabel = updated.start_date ? formatJalali(dayNumberToIso(updated.start_date, day)) : "";
      notify(
        "success",
        updated.is_default
          ? `Day ${day}${dateLabel ? ` (${dateLabel})` : ""} is now today's workout for everyone`
          : `Day ${day}${dateLabel ? ` (${dateLabel})` : ""} is now today's workout — dates updated`
      );
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not set today's workout."));
    } finally {
      setDayBusy(false);
    }
  }

  function handleCopyDay(day: number) {
    const w = cycleWorkouts[day];
    if (!w || !selectedCycle) return;
    setClipboard({
      title: w.title,
      coachName: w.coach_name,
      sections: JSON.parse(JSON.stringify(w.sections)), // independent copy
      fromCycleName: selectedCycle.name,
      fromDay: day,
      isRestDay: w.is_rest_day,
    });
    notify("success", `Copied day ${day} — “${w.title}”`);
  }

  async function pasteDay(day: number) {
    if (!clipboard || !selectedCycleId || dayBusy) return;
    const cycleId = selectedCycleId;
    setDayBusy(true);
    try {
      const saved = await persistCycleWorkout(cycleId, day, {
        title: clipboard.title,
        coachName: clipboard.coachName ?? undefined,
        sections: clipboard.sections,
        isRestDay: clipboard.isRestDay,
      });
      if (activeCycleRef.current !== cycleId) return; // switched cycles meanwhile
      setCycleWorkouts((prev) => ({ ...prev, [saved.day_number]: saved }));
      notify("success", `Pasted “${clipboard.title}” into day ${day}`);
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not paste the workout."));
    } finally {
      setDayBusy(false);
    }
  }

  /** Replacing an existing workout asks first; an empty day is filled right away. */
  function handlePasteDay(day: number) {
    if (cycleWorkouts[day]) setConfirmPasteDay(day);
    else pasteDay(day);
  }

  /** After days shifted on the server, reload the loaded days so the slider matches. */
  async function reloadAfterShift(cycleId: number, newCount: number, toDelta: number): Promise<boolean> {
    blockBusy.current = true; // a block card can't be clicked mid-refresh
    try {
      const from = Math.min(win.from, blockStart(newCount));
      const to = Math.min(newCount, Math.max(from, win.to + toDelta));
      const data = await fetchCycleWorkouts(cycleId, from, to);
      if (activeCycleRef.current !== cycleId) return false;
      const map: Record<number, CycleWorkout> = {};
      for (const w of data) map[w.day_number] = w;
      setCycleWorkouts(map);
      setWin({ from, to });
      return true;
    } catch {
      return false;
    } finally {
      blockBusy.current = false;
    }
  }

  async function handleInsertDay(day: number) {
    if (!selectedCycleId || dayBusy) return;
    const cycleId = selectedCycleId;
    setDayBusy(true);
    setCycleError(null);
    try {
      const updated = await api.post<TrainingCycle>(`/cycles/${cycleId}/days/${day}/insert-after`);
      if (activeCycleRef.current !== cycleId) return;
      setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setCycleDayCount(updated.day_count);
      const ok = await reloadAfterShift(cycleId, updated.day_count, +1);
      setSelectedDayNumber(day + 1);
      notify(
        ok ? "success" : "error",
        ok
          ? `Added an empty day ${day + 1}. Later days moved forward by one.`
          : "The day was added, but the view couldn't refresh. Please reload the page."
      );
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not add a day."));
    } finally {
      setDayBusy(false);
    }
  }

  async function executeDeleteDay() {
    const day = confirmDeleteDay;
    setConfirmDeleteDay(null);
    if (day === null || !selectedCycleId || dayBusy) return;
    const cycleId = selectedCycleId;
    setDayBusy(true);
    setCycleError(null);
    try {
      const updated = await api.post<TrainingCycle>(`/cycles/${cycleId}/days/${day}/remove-day`);
      if (activeCycleRef.current !== cycleId) return;
      setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setCycleDayCount(updated.day_count);
      const ok = await reloadAfterShift(cycleId, updated.day_count, 0);
      // Keep looking at the same workout: days after the deleted one moved back by one.
      const nextSelected = selectedDayNumber > day ? selectedDayNumber - 1 : selectedDayNumber;
      setSelectedDayNumber(Math.max(1, Math.min(nextSelected, updated.day_count)));
      notify(
        ok ? "success" : "error",
        ok
          ? `Deleted day ${day}. Later days moved back by one.`
          : "The day was deleted, but the view couldn't refresh. Please reload the page."
      );
    } catch (err) {
      notify("error", getErrorMessage(err, "Could not delete the day."));
    } finally {
      setDayBusy(false);
    }
  }

  async function handleAppended(res: AppendResult, sourceName: string) {
    const targetId = res.cycle.id;
    // Was the coach looking at the end of the cycle? (read BEFORE the state updates below)
    const wasAtEnd = selectedCycleId === targetId && win.to >= (selectedCycle?.day_count ?? 0);

    setCycles((prev) => prev.map((c) => (c.id === targetId ? { ...c, ...res.cycle } : c)));
    if (selectedCycleId === targetId) setCycleDayCount(res.cycle.day_count);

    notify(
      "success",
      `Added “${sourceName}” to days ${res.first_new_day}–${res.last_new_day} (${res.copied_workouts} ${res.copied_workouts === 1 ? "workout" : "workouts"
      } copied)${wasAtEnd ? "" : ". Use the “Next” card on the slider to reach them."}`
    );

    // At the end of the cycle: load the new block and jump to the first new day.
    if (wasAtEnd) {
      const ok = await loadBlock("next", res.cycle.day_count);
      if (ok && !isEditing) setSelectedDayNumber(res.first_new_day);
    }
  }


  // ─── Athletes view ────────────────────────────────────────────────
  const [athleteQuery, setAthleteQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [athletesLoading, setAthletesLoading] = useState(false);
  const [athletesLoaded, setAthletesLoaded] = useState(false);
  const [athletesError, setAthletesError] = useState<string | null>(null);
  const [athletesRefresh, setAthletesRefresh] = useState(0);

  useEffect(() => {
    if (dashboardView !== "athletes" || !isCoach) return;
    let cancelled = false;
    setAthletesLoading(true);
    setAthletesError(null);
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (athleteQuery.trim()) params.set("q", athleteQuery.trim());
      if (roleFilter !== "all") params.set("role", roleFilter);
      const qs = params.toString();
      api
        .get<Athlete[]>(`/users${qs ? `?${qs}` : ""}`)
        .then((res) => {
          if (cancelled) return;
          setAthletes(res);
          setAthletesLoaded(true);
        })
        .catch((err) => {
          if (!cancelled)
            setAthletesError(err instanceof ApiError ? err.message : "Failed to load athletes");
        })
        .finally(() => {
          if (!cancelled) setAthletesLoading(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [dashboardView, athleteQuery, roleFilter, athletesRefresh, isCoach]);

  // Which role chip looks active: the explicit chip, or the keyword typed in the search box.
  const activeRoleChip: Role | "all" = roleFilter !== "all" ? roleFilter : (keywordRole(athleteQuery) ?? "all");

  function selectRoleChip(value: Role | "all") {
    setRoleFilter(value);
    if (value === "all") setAthleteQuery((q) => stripRoleKeywords(q));
  }

  function handleRoleChanged(id: number, role: Role) {
    setAthletes((prev) => prev.map((a) => (a.id === id ? { ...a, role } : a)));
    setAthletesRefresh((k) => k + 1); // re-run the search so filters stay correct
  }

  function handleRowContextMenu(e: React.MouseEvent<HTMLDivElement>, athlete: Athlete) {
    if (!isCoach) return;
    e.preventDefault();
    let x = e.clientX;
    let y = e.clientY;
    if (x === 0 && y === 0) {
      // opened with the keyboard (context-menu key / Shift+F10)
      const r = e.currentTarget.getBoundingClientRect();
      x = r.left + 28;
      y = r.top + r.height / 2;
    }
    menuTriggerRef.current = null;
    setMenu({ athlete, x, y });
  }

  function handleMenuButton(e: React.MouseEvent<HTMLButtonElement>, athlete: Athlete) {
    e.stopPropagation();
    if (menu?.athlete.id === athlete.id) {
      closeMenu();
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    menuTriggerRef.current = e.currentTarget;
    setMenu({ athlete, x: Math.max(8, r.right - MENU_W), y: r.bottom + 6 });
  }

  function initialsOf(a: { full_name?: string | null; username?: string | null }) {
    const source = (a.full_name?.trim() || a.username || "").trim();
    return source.slice(0, 2).toUpperCase();
  }

  // ─── Nav ──────────────────────────────────────────────────────────
  const navItems: { id: DashboardView; icon: IconName; label: string }[] = [
    { id: "home", icon: "home", label: "Home" },
    { id: "training-cycles", icon: "cycles", label: "Training cycles" },
    ...(isCoach ? [{ id: "athletes" as const, icon: "athletes" as const, label: "Athletes" }] : []),
    { id: "notifications", icon: "bell", label: "Notifications" },
    { id: "messages", icon: "chat", label: "Direct Messages" }
  ];
  const viewTitle = navItems.find((n) => n.id === dashboardView)?.label ?? "Dashboard";

  function goTo(view: DashboardView) {
    setMenu(null);
    setDashboardView(view);
    setSidebarOpen(false);
  }

  async function jumpToDay(cycle: TrainingCycle, day: number, athletes: boolean) {
    const d = Math.min(Math.max(1, day), cycle.day_count);
    if (d < win.from || d > win.to) {
      const from = blockStart(d);
      const to = Math.min(cycle.day_count, from + BLOCK_DAYS - 1);
      try {
        const data = await fetchCycleWorkouts(cycle.id, from, to);
        if (activeCycleRef.current !== cycle.id) return;
        const map: Record<number, CycleWorkout> = {};
        for (const w of data) map[w.day_number] = w;
        setCycleWorkouts(map);
        setWin({ from, to });
      } catch (err) {
        notify("error", getErrorMessage(err, "Could not open that day."));
        return;
      }
    }
    setSelectedDayNumber(d);
    if (athletes && isCoach) setCycleAthletesModalOpen(true);
  }

  async function openNotification(n: NotificationItem) {
    if (isEditing) {
      notify("error", "Save or cancel the workout you're editing first.");
      return;
    }
    if (!n.is_read) notif.markRead(n.id);
    setFocusComment(null);
    if (n.type === "log" && n.workout_id) {
      await openLogReply({ workout_id: n.workout_id }, { athleteId: n.actor_id });
      return;
    }
    if (!n.cycle_id) return;
    let list = cycles;
    if (!list.some((c) => c.id === n.cycle_id)) {
      try {
        list = await fetchCycles(!!isCoach);
        setCycles(list);
      } catch {
        /* handled below */
      }
    }
    const cycle = list.find((c) => c.id === n.cycle_id);
    if (!cycle) {
      notify("error", "You no longer have access to that cycle.");
      return;
    }
    const day = n.day_number ?? 1;
    if (n.comment_id && n.workout_id) {
      setFocusComment({ workoutId: n.workout_id, commentId: n.comment_id, nonce: Date.now() });
    }
    goTo("training-cycles");
    if (cycle.id !== selectedCycleId) {
      jumpRef.current = { cycleId: cycle.id, day, athletes: n.type === "log" };
      handleSelectCycle(cycle);
      return;
    }
    jumpToDay(cycle, day, n.type === "log");
  }

  async function openLogReply(reply: Pick<LogReply, "workout_id">, log?: { athleteId: number | null }) {
    if (isEditing) {
      notify("error", "Save or cancel the workout you're editing first.");
      return;
    }
    let target: { cycle_id: number; day_number: number };
    let list: TrainingCycle[];
    try {
      target = await api.get<{ cycle_id: number; day_number: number }>(`/log-replies/workout/${reply.workout_id}`);
      list = await fetchCycles(!!isCoach);
    } catch (err) {
      notify(
        "error",
        err instanceof ApiError && err.status === 404
          ? "That workout was deleted, or you no longer have access to it."
          : getErrorMessage(err, "Could not open that workout.")
      );
      return;
    }
    setCycles(list);
    const cycle = list.find((c) => c.id === target.cycle_id);
    if (!cycle) {
      notify("error", "You no longer have access to that cycle.");
      return;
    }
    setLogTarget(log?.athleteId ? { athleteId: log.athleteId, workoutId: reply.workout_id } : null);
    goTo("training-cycles");
    if (cycle.id !== selectedCycleId) {
      jumpRef.current = { cycleId: cycle.id, day: target.day_number, athletes: !!log };
      handleSelectCycle(cycle);
      return;
    }
    setCycleDayCount(cycle.day_count);
    jumpToDay(cycle, target.day_number, !!log);
  }

  function renderSidebar() {
    if (!currentUser) return null;
    return (
      <div className="shrink-0">
        {sidebarOpen && (
          <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-40 bg-black/60 lg:hidden" />
        )}
        <aside
          className={`fixed left-0 top-20 z-50 h-[calc(100vh-5rem)] w-64 border-r border-white/5 bg-gray-950 transition-transform duration-300 lg:sticky lg:z-auto lg:bg-gray-950/95 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"
            } lg:translate-x-0`}
        >
          <div className="flex h-full flex-col overflow-y-auto">
            <div className="flex items-center gap-3 border-b border-white/5 px-5 py-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-sm font-bold text-[#B4E3BD]">
                {initialsOf(currentUser)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {currentUser.full_name || currentUser.username}
                </p>
                <p className="text-xs capitalize text-gray-500">{currentUser.role}</p>
              </div>
            </div>

            <nav className="flex-1 space-y-1 px-3 py-4">
              {navItems.map((item) => {
                const active = dashboardView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goTo(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`relative flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold transition-colors ${active
                      ? "bg-[#B4E3BD]/10 text-[#B4E3BD]"
                      : "text-gray-400 hover:bg-white/5 hover:text-white"
                      }`}
                  >
                    {active && (
                      <span className="absolute inset-y-2 start-0 w-1 rounded-full bg-[#B4E3BD]" />
                    )}
                    <Ico name={item.icon} size={19} />
                    <span>{item.label}</span>
                    {(item.id === "notifications" && notif.unread > 0) && (
                      <span className="ms-auto rounded-full bg-[#B4E3BD] px-2 py-0.5 text-[11px] font-bold text-black">
                        {notif.unread > 99 ? "99+" : notif.unread}
                      </span>
                    )}
                    {(item.id === "messages" && dms.unreadCount > 0) && (
                      <span className="ms-auto rounded-full bg-[#B4E3BD] px-2 py-0.5 text-[11px] font-bold text-black">
                        {dms.unreadCount > 99 ? "99+" : dms.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-white/5 px-3 py-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold text-gray-500 transition-colors hover:bg-red-950/20 hover:text-red-400"
              >
                <Ico name="logout" size={19} />
                <span>Log out</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  // ─── Home ─────────────────────────────────────────────────────────
  function renderHomeView() {
    if (!currentUser) return null;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const memberSince = currentUser.created_at
      ? new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", day: "numeric" }).format(
        new Date(currentUser.created_at)
      )
      : "—";
    const newestCycle = sortedCycles[0] ?? null;

    return (
      <div className="px-5 py-8 sm:px-8 sm:py-12">
        <div className="mx-auto max-w-3xl">
          <div className="relative overflow-hidden rounded-3xl border border-[#B4E3BD]/20 bg-gradient-to-br from-[#16201a] via-gray-900 to-gray-950 p-7 sm:p-10">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#B4E3BD]/10 blur-3xl"
            />
            <p className="text-sm font-semibold text-[#B4E3BD]">{greeting}</p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
              {currentUser.full_name || currentUser.username}
            </h1>
            <p className="mt-3 max-w-md text-base leading-relaxed text-gray-400">
              {newestCycle
                ? `Your latest cycle is “${newestCycle.name}”. Pick up where you left off.`
                : "Your training cycles will show up here once your coach assigns one to you."}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <PrimaryButton onClick={() => goTo("training-cycles")}>
                <Ico name="cycles" size={16} />
                Open training cycles
              </PrimaryButton>
              <button
                type="button"
                onClick={() => setRecordsModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-700 px-5 py-2.5 text-sm font-semibold text-gray-200 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD]"
              >
                <Ico name="trophy" size={16} />
                My records
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
              <p className="text-xs font-medium text-gray-500">Role</p>
              <p className="mt-2 text-xl font-bold capitalize text-white">{currentUser.role}</p>
            </div>
            <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
              <p className="text-xs font-medium text-gray-500">Training cycles</p>
              <p className="mt-2 text-xl font-bold text-white">{cycles.length}</p>
            </div>
            <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
              <p className="text-xs font-medium text-gray-500">Member since</p>
              <p className="mt-2 text-sm font-semibold text-white">{memberSince}</p>
            </div>
          </div>
          {/* GUIDE */}
          <details dir="rtl" className="group mt-5 overflow-hidden rounded-2xl border border-gray-800 bg-gray-900/60 font-body-fa">

            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5 transition hover:bg-gray-800/40 [&::-webkit-details-marker]:hidden [&::marker]:content-['']">

              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#B4E3BD]/10 text-[#B4E3BD]">
                  <Ico name="question" size={26} />
                </div>

                <div>
                  <p className="font-bold text-white">راهنمای برنامه‌ها</p>
                  <p className="mt-1 text-xs text-gray-500">
                    آشنایی با نحوه استفاده از پنل کاربری
                  </p>
                </div>
              </div>

              <Ico
                name="arrow"
                size={18}
                className="shrink-0 text-gray-500 transition-transform duration-300 group-open:rotate-180"
              />

            </summary>

            <div className="border-t border-gray-800 px-5 py-6 text-right">
              <p className="mb-6 text-sm leading-7 text-gray-400">
                برای شروع تمرین، کافی است مراحل زیر را به ترتیب دنبال کنید.
                تمام بخش‌های موردنیاز برای مشاهده برنامه، ثبت عملکرد و
                پیگیری پیشرفت شما در این پنل قرار دارند.
              </p>

              <div className="space-y-6">

                {[
                  {
                    number: "01",
                    title: "مشاهده برنامه تمرینی",
                    subtitle: "Training Cycles",
                    description:
                      "برنامه‌های تمرینی شما توسط مربی در این بخش قرار می‌گیرند. وارد برنامه شوید و روز تمرینی موردنظر خود را انتخاب کنید تا حرکات، تعداد تکرارها و توضیحات هر تمرین را مشاهده کنید.",
                  },
                  {
                    number: "02",
                    title: "ثبت عملکرد تمرین",
                    subtitle: "Log Workout",
                    description:
                      "پس از انجام تمرین، وارد بخش ثبت عملکرد شوید و نتایج خود را برای همان روز ثبت کنید. با این کار، عملکرد شما ذخیره می‌شود و مربی‌تان می‌تواند روند تمرین و پیشرفت شما را بررسی کند.",
                  },
                  {
                    number: "03",
                    title: "مشاهده و ثبت رکوردها",
                    subtitle: "My Records",
                    description:
                      "در این بخش می‌توانید رکوردهای شخصی خود را مشاهده و رکوردهای جدیدتان را ثبت کنید. با ثبت منظم رکوردها، می‌توانید پیشرفت خود را در طول زمان دنبال کنید.",
                  },
                ].map((step) => (
                  <div key={step.number} className="flex gap-4">

                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#B4E3BD]/20 bg-[#B4E3BD]/10 text-xs font-bold tabular-nums text-[#B4E3BD]">
                      {step.number}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-white">
                        {step.title}
                      </h3>

                      <p className="mt-0.5 text-[11px] font-medium tracking-wide text-[#B4E3BD]/90">
                        {step.subtitle}
                      </p>

                      <p className="mt-2 text-sm leading-7 text-gray-400">
                        {step.description}
                      </p>
                    </div>

                  </div>
                ))}

              </div>

              <div className="mt-7 rounded-xl border border-[#B4E3BD]/15 bg-[#B4E3BD]/5 p-4">
                <p className="text-sm font-bold text-[#B4E3BD]">
                  یک پیشنهاد برای شما
                </p>
                <p className="mt-1 text-xs leading-6 text-gray-400">
                  بعد از هر جلسه تمرین، عملکرد خود را ثبت کنید تا
                  هم شما و هم مربی‌تان بتوانید روند پیشرفتتان را دنبال کنید.
                </p>
              </div>
            </div>
          </details>
        </div>
      </div>
    );
  }

  // ─── Athletes ─────────────────────────────────────────────────────
  function renderAthletesView() {
    const chips: { value: Role | "all"; label: string; active: string }[] = [
      { value: "all", label: "All", active: "border-[#B4E3BD] bg-[#B4E3BD] text-black" },
      { value: "member", label: "Members", active: "border-emerald-400/60 bg-emerald-500/15 text-emerald-300" },
      { value: "coach", label: "Coaches", active: "border-amber-400/60 bg-amber-400/15 text-amber-300" },
      { value: "admin", label: "Admins", active: "border-red-400/60 bg-red-500/15 text-red-400" },
    ];
    const hasFilter = activeRoleChip !== "all" || athleteQuery.trim() !== "";
    const firstLoad = athletesLoading && !athletesLoaded;

    return (
      <div className="px-5 py-8 sm:px-8 sm:py-10">
        <div className="mx-auto max-w-3xl">
          {!isCoach ? (
            <div className="rounded-3xl border border-dashed border-gray-800 bg-gray-900/30 px-6 py-16 text-center">
              <p className="text-base font-semibold text-gray-300">Coaches and admins only</p>
              <p className="mt-1 text-sm text-gray-600">You don&apos;t have access to the athlete roster.</p>
            </div>
          ) : (
            <>
              <header className="mb-6">
                <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Athletes</h1>
                <p className="mt-1 text-sm text-gray-400">
                  Right-click an athlete (or tap <span className="text-gray-300">⋯</span>) to add a cycle or change
                  their role.
                </p>
              </header>

              <div className="relative mb-3">
                <Ico
                  name="search"
                  size={16}
                  className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-gray-600"
                />
                <input
                  type="text"
                  value={athleteQuery}
                  onChange={(e) => setAthleteQuery(e.target.value)}
                  placeholder="Search by name, email, phone — or type coach / admin"
                  aria-label="Search athletes"
                  className="w-full rounded-2xl border border-gray-800 bg-gray-900/60 py-3 ps-11 pe-10 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]"
                />
                {athleteQuery && (
                  <button
                    type="button"
                    onClick={() => setAthleteQuery("")}
                    aria-label="Clear search"
                    className="absolute inset-y-0 end-3 flex items-center text-gray-500 transition hover:text-gray-200"
                  >
                    <Ico name="x" size={14} />
                  </button>
                )}
              </div>

              <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by role">
                {chips.map((c) => {
                  const on = activeRoleChip === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => selectRoleChip(c.value)}
                      aria-pressed={on}
                      className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition ${on ? c.active : "border-gray-800 bg-gray-900/60 text-gray-400 hover:border-gray-600 hover:text-white"
                        }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
                {athletesLoading && athletesLoaded && <Spinner className="ms-1 text-gray-500" />}
              </div>

              <div className="space-y-2.5">
                {firstLoad && (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-800 bg-gray-900/40 px-6 py-12 text-sm text-gray-500">
                    <Spinner className="text-[#B4E3BD]" />
                    Loading athletes…
                  </div>
                )}
                {!firstLoad && athletesError && (
                  <div className="rounded-2xl border border-red-900/50 bg-red-950/20 px-6 py-8 text-center">
                    <p className="text-sm text-red-400">{athletesError}</p>
                    <button
                      type="button"
                      onClick={() => setAthletesRefresh((k) => k + 1)}
                      className="mt-3 text-xs font-semibold text-gray-300 underline underline-offset-4 hover:text-white"
                    >
                      Try again
                    </button>
                  </div>
                )}
                {!firstLoad && !athletesError && athletes.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-gray-800 bg-gray-900/30 px-6 py-14 text-center text-sm text-gray-400">
                    {hasFilter
                      ? "No athletes match your search. Try a shorter name or clear the filter."
                      : "No athletes have registered yet."}
                  </div>
                )}

                {!firstLoad && !athletesError && athletes.length > 0 && (
                  <div className={`space-y-2.5 transition-opacity ${athletesLoading ? "opacity-60" : "opacity-100"}`}>
                    {athletes.map((a) => {
                      const open = menu?.athlete.id === a.id;
                      const isSelf = currentUser?.id === a.id;
                      return (
                        <div
                          key={a.id}
                          onContextMenu={(e) => handleRowContextMenu(e, a)}
                          className={`group flex items-center rounded-2xl border transition ${open
                            ? "border-[#B4E3BD]/60 bg-gray-900"
                            : "border-gray-800 bg-gray-900/60 hover:border-[#B4E3BD]/40 hover:bg-gray-900"
                            }`}
                        >
                          <button
                            type="button"
                            onClick={() => setRecordsFor(a)}
                            className="flex min-w-0 flex-1 items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/50"
                          >
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#B4E3BD]/15 text-sm font-bold text-[#B4E3BD]">
                              {initialsOf(a)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="truncate text-sm font-semibold text-white">
                                  {a.full_name || a.username}
                                </span>
                                {isSelf && (
                                  <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-gray-300">
                                    You
                                  </span>
                                )}
                              </span>
                              <span className="block truncate text-xs text-gray-500">
                                @{a.username}
                                {a.email ? ` · ${a.email}` : ""}
                                {a.phone ? ` · ${a.phone}` : ""}
                              </span>
                            </span>
                            <RoleBadge role={a.role} />
                          </button>
                          <button
                            type="button"
                            data-menu-trigger
                            onClick={(e) => handleMenuButton(e, a)}
                            aria-label={`Actions for ${a.full_name || a.username}`}
                            aria-haspopup="menu"
                            aria-expanded={open}
                            className={`me-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full outline-none transition focus-visible:ring-2 focus-visible:ring-[#B4E3BD]/50 ${open
                              ? "bg-[#B4E3BD]/15 text-[#B4E3BD]"
                              : "text-gray-500 hover:bg-white/5 hover:text-white"
                              }`}
                          >
                            <Ico name="more" size={18} stroke={3} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {!firstLoad && !athletesError && athletes.length > 0 && (
                <p className="mt-4 text-xs text-gray-600">
                  {athletes.length} {activeRoleChip === "all" ? "athlete" : ROLE_META[activeRoleChip].label.toLowerCase()}
                  {athletes.length !== 1 ? "s" : ""}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // ─── Training cycles ──────────────────────────────────────────────
  function renderWorkoutArea() {
    if (!selectedCycle) return null;

    const selectedDayIso = selectedCycle.start_date
      ? dayNumberToIso(selectedCycle.start_date, selectedDayNumber)
      : "";
    const selectedDateLabel = selectedDayIso ? formatJalali(selectedDayIso) : "";
    const selectedDateFull = selectedDayIso ? formatJalaliFull(selectedDayIso) : "";
    const dayHeading = [`Day ${selectedDayNumber}`, selectedDateLabel, formatWeekday(selectedDayIso)]
      .filter(Boolean)
      .join(", ");
    const isSelectedToday = todayDayNumber === selectedDayNumber;
    const isRest = !!selectedCycleWorkout?.is_rest_day;

    const header = (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSelectDay(Math.max(1, selectedDayNumber - 1))}
            disabled={selectedDayNumber <= 1}
            aria-label="Previous day"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-800 text-gray-300 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD] disabled:opacity-30"
          >
            <Ico name="left" size={16} />
          </button>
          <div className="min-w-0 px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold leading-tight text-white">
                {dayHeading}
              </h2>
              {isSelectedToday && (
                <span className="rounded-full bg-[#B4E3BD] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-black">
                  Today
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500">
              {selectedDateFull ? `${selectedDateFull} · ` : ""}{selectedCycle.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSelectDay(Math.min(cycleDayCount, selectedDayNumber + 1))}
            disabled={selectedDayNumber >= cycleDayCount}
            aria-label="Next day"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-800 text-gray-300 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD] disabled:opacity-30"
          >
            <Ico name="right" size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isEditing && !loadingCycleWorkouts && selectedCycleWorkout && !isRest && (
            <PrimaryButton onClick={() => setLogModalOpen(true)} className="!px-4 !py-1.5 !text-xs">
              <Ico name="clipboard" size={14} />
              Log workout
            </PrimaryButton>
          )}
          {isCoach && !isEditing && (
            <GhostButton onClick={() => setCycleAthletesModalOpen(true)}>
              <Ico name="athletes" size={13} />
              Athletes
            </GhostButton>
          )}
          {isCoach && !isEditing && !loadingCycleWorkouts && selectedCycleWorkout && !isRest && (
            <GhostButton onClick={startCycleEditing}>
              <Ico name="pencil" size={13} />
              Edit
            </GhostButton>
          )}
        </div>
      </div>
    );

    return (
      <section>
        {header}

        {loadingCycleWorkouts && (
          <div className="flex items-center justify-center gap-2 rounded-3xl border border-gray-800 bg-gray-900/60 px-6 py-14 text-sm text-gray-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />
            Loading workout…
          </div>
        )}

        {!loadingCycleWorkouts && cycleLoadError && (
          <div className="rounded-3xl border border-red-900/50 bg-red-950/30 px-6 py-8 text-center text-sm text-red-400">
            {cycleLoadError}
          </div>
        )}

        {/* Rest day view */}
        {!loadingCycleWorkouts && !cycleLoadError && !isEditing && selectedCycleWorkout && isRest && (
          <div key={`${selectedCycle.id}-${selectedDayNumber}`} className="animate-[fadeIn_0.3s_ease-out]">
            <RestDayCard
              isCoach={isCoach}
              busy={saving}
              onChange={startCycleEditing}
              onRemove={deleteWorkout}
            />
          </div>
        )}

        {/* Read view */}
        {!loadingCycleWorkouts && !cycleLoadError && !isEditing && selectedCycleWorkout && !isRest && (
          <div key={`${selectedCycle.id}-${selectedDayNumber}`} className="animate-[fadeIn_0.3s_ease-out]">
            <div className="rounded-3xl border border-gray-800 bg-gray-900/80 p-5 sm:p-7">
              <h3 className="text-2xl font-black tracking-tight text-white">{selectedCycleWorkout.title}</h3>
              {selectedCycleWorkout.coach_name && (
                <p className="mt-1 text-xs text-gray-500">Programmed by {selectedCycleWorkout.coach_name}</p>
              )}
              <div className="mt-5 space-y-3">
                {selectedCycleWorkout.sections.map((section) => (
                  <SectionBlock key={section.id} section={section} />
                ))}
                {selectedCycleWorkout.sections.length === 0 && (
                  <p className="text-sm text-gray-500">No details added yet.</p>
                )}
              </div>
            </div>
            <WorkoutComments
              workoutId={selectedCycleWorkout.id}
              isCoach={isCoach}
              focus={focusComment?.workoutId === selectedCycleWorkout.id ? focusComment : null}
              onFocusDone={() => setFocusComment(null)}
            />
          </div>
        )}

        {/* Empty view */}
        {!loadingCycleWorkouts && !cycleLoadError && !isEditing && !selectedCycleWorkout && (
          <div className="flex flex-col items-center rounded-3xl border border-dashed border-gray-800 bg-gray-900/40 px-6 py-14 text-center">
            <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#B4E3BD]/10 text-[#B4E3BD]">
              <Ico name="clipboard" size={22} />
            </span>
            <p className="text-sm font-semibold text-gray-200">
              {dayHeading} has no workout yet
            </p>
            <p className="mt-1 max-w-xs text-sm text-gray-500">
              {isCoach
                ? "Add a workout to program this day, or mark it as a rest day."
                : "Your coach hasn't programmed this day. Check back soon."}
            </p>
            {isCoach && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <PrimaryButton onClick={startCycleEditing} disabled={saving}>
                  <Ico name="plus" size={15} />
                  Add workout
                </PrimaryButton>
                <button
                  type="button"
                  onClick={addRestDay}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-700 px-5 py-2.5 text-sm font-semibold text-gray-200 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Ico name="moon" size={15} />
                  Add rest day
                </button>
              </div>
            )}
          </div>
        )}

        {/* Editor */}
        {isEditing && draft && (
          <div className="rounded-3xl border border-[#B4E3BD]/30 bg-gray-900/80 p-5 sm:p-7">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-400">Title</label>
                <input
                  className={inputClasses}
                  value={draft.title}
                  onChange={(e) => updateDraftField("title", e.target.value)}
                  placeholder="e.g. Strength + Metcon"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-400">Coach name (optional)</label>
                <input
                  className={inputClasses}
                  value={draft.coachName ?? ""}
                  onChange={(e) => updateDraftField("coachName", e.target.value || undefined)}
                  placeholder="Your name"
                />
              </div>
            </div>

            <div className="mt-6">
              <p className="mb-3 text-xs font-semibold text-gray-400">
                Sections{draft.sections.length > 0 ? ` (${draft.sections.length})` : ""}
              </p>
              {draft.sections.length === 0 && (
                <div className="rounded-2xl border border-dashed border-gray-800 px-4 py-8 text-center text-sm text-gray-500">
                  No sections yet. Add a warm-up, a lift or a metcon.
                </div>
              )}
              <div className="space-y-2">
                {draft.sections.map((s: any, i: number) => (
                  <div
                    key={s.id}
                    className="flex items-center gap-3 rounded-2xl border border-gray-800 bg-gray-950/60 px-3 py-3 sm:px-4"
                  >
                    <div className="flex shrink-0 flex-col">
                      <button
                        type="button"
                        onClick={() => moveSection(i, -1)}
                        disabled={i === 0}
                        aria-label="Move section up"
                        className="rounded p-0.5 text-gray-500 transition hover:text-[#B4E3BD] disabled:opacity-20"
                      >
                        <Ico name="up" size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(i, 1)}
                        disabled={i === draft.sections.length - 1}
                        aria-label="Move section down"
                        className="rounded p-0.5 text-gray-500 transition hover:text-[#B4E3BD] disabled:opacity-20"
                      >
                        <Ico name="down" size={15} />
                      </button>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{s.label || "Untitled section"}</p>
                      <p className="truncate text-xs text-gray-500">
                        {sectionTag(s)}
                        {s.type === "single" && s.movement_name ? ` · ${s.movement_name}` : ""}
                      </p>
                    </div>
                    <GhostButton
                      onClick={() => {
                        setEditingSection(s);
                        setTimeout(() => setSectionBuilderOpen(true), 10);
                      }}
                    >
                      Edit
                    </GhostButton>
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveSection(s.id)}
                      aria-label="Remove section"
                      className="rounded-full p-2 text-gray-600 transition hover:bg-red-950/30 hover:text-red-400"
                    >
                      <Ico name="trash" size={15} />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingSection(null);
                  setSectionBuilderOpen(true);
                }}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-gray-700 py-3 text-sm font-semibold text-gray-400 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD]"
              >
                <Ico name="plus" size={15} />
                Add section
              </button>
            </div>

            {saveError && (
              <p className="mt-4 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-400">
                {saveError}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-gray-800 pt-5">
              <PrimaryButton onClick={saveCycleDraft} disabled={saving}>
                {saving ? "Saving…" : "Save workout"}
              </PrimaryButton>
              <button
                type="button"
                onClick={cancelEditing}
                disabled={saving}
                className="rounded-full border border-gray-800 px-5 py-2.5 text-sm font-semibold text-gray-300 transition hover:border-gray-600 disabled:opacity-50"
              >
                Cancel
              </button>
              {selectedCycleWorkout && (
                <button
                  type="button"
                  onClick={() => (isRest ? deleteWorkout() : setConfirmDeleteWorkout(true))}
                  disabled={saving}
                  className="ms-auto inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold text-red-400/80 transition hover:text-red-400"
                >
                  <Ico name="trash" size={15} />
                  {isRest ? "Remove rest day" : "Delete workout"}
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    );
  }

  function renderTrainingCyclesView() {
    const programmedCount = allProgrammed?.length ?? 0;
    const progress = cycleDayCount > 0 ? Math.min(100, Math.round((programmedCount / cycleDayCount) * 100)) : 0;

    return (
      <div className="px-5 py-8 sm:px-8 sm:py-10">
        <div className="mx-auto max-w-4xl">
          <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Training cycles</h1>
              <p className="mt-1 text-sm text-gray-400">Pick a cycle, then a day to see the workout.</p>
            </div>
            <GhostButton onClick={() => setRecordsModalOpen(true)}>
              <Ico name="trophy" size={14} />
              My records
            </GhostButton>
          </header>

          {/* Cycle picker */}
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {cyclesLoading && (
              <span className="inline-flex items-center gap-2 text-sm text-gray-500">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#B4E3BD] border-t-transparent" />
                Loading cycles…
              </span>
            )}
            {!cyclesLoading &&
              sortedCycles.map((cycle) => {
                const active = cycle.id === selectedCycleId;
                return (
                  <button
                    key={cycle.id}
                    type="button"
                    onClick={() => handleSelectCycle(cycle)}
                    aria-pressed={active}
                    className={`flex max-w-[220px] items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-all ${active
                      ? "border-[#B4E3BD] bg-[#B4E3BD] text-black"
                      : "border-gray-800 bg-gray-900/80 text-gray-300 hover:border-[#B4E3BD]/50 hover:text-white"
                      }`}
                  >
                    {cycle.is_default && (
                      <Ico name="star" size={12} className={active ? "text-black/70" : "text-[#B4E3BD]"} />
                    )}
                    <span className="truncate">{cycle.name}</span>
                    <span className={`shrink-0 text-[11px] font-medium ${active ? "text-black/60" : "text-gray-500"}`}>
                      {cycle.day_count}d
                    </span>
                  </button>
                );
              })}

            {isCoach && !cyclesLoading && !cycleCreating && (
              <button
                type="button"
                onClick={() => setCycleCreating(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-gray-700 px-4 py-2 text-sm font-semibold text-gray-400 transition hover:border-[#B4E3BD]/60 hover:text-[#B4E3BD]"
              >
                <Ico name="plus" size={14} />
                New cycle
              </button>
            )}
            {isCoach && cycleCreating && (
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  className="w-44 rounded-full border border-[#B4E3BD]/50 bg-gray-900 px-4 py-2 text-sm text-white outline-none placeholder:text-gray-600"
                  value={cycleDraftName}
                  onChange={(e) => setCycleDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateCycle();
                    if (e.key === "Escape") {
                      setCycleCreating(false);
                      setCycleDraftName("");
                    }
                  }}
                  placeholder="Cycle name"
                />
                <PrimaryButton
                  onClick={handleCreateCycle}
                  disabled={!cycleDraftName.trim()}
                  className="!px-4 !py-2 !text-xs"
                >
                  Create
                </PrimaryButton>
                <button
                  type="button"
                  onClick={() => {
                    setCycleCreating(false);
                    setCycleDraftName("");
                  }}
                  aria-label="Cancel"
                  className="rounded-full p-2 text-gray-500 transition hover:text-white"
                >
                  <Ico name="x" size={16} />
                </button>
              </div>
            )}
          </div>

          {cycleError && (
            <p className="mb-4 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-400">
              {cycleError}
            </p>
          )}

          {/* Empty: no cycles */}
          {!selectedCycle && !cyclesLoading && (
            <div className="flex flex-col items-center rounded-3xl border border-dashed border-gray-800 bg-gray-900/40 px-6 py-20 text-center">
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#B4E3BD]/10 text-[#B4E3BD]">
                <Ico name="cycles" size={22} />
              </span>
              <p className="text-sm font-semibold text-gray-200">No training cycles yet</p>
              <p className="mt-1 max-w-xs text-sm text-gray-500">
                {isCoach
                  ? "Create your first cycle, then program each day."
                  : "No cycle has been assigned to you yet. Ask your coach to add you to one."}
              </p>
              {isCoach && (
                <PrimaryButton onClick={() => setCycleCreating(true)} className="mt-5">
                  <Ico name="plus" size={15} />
                  Create first cycle
                </PrimaryButton>
              )}
            </div>
          )}

          {selectedCycle && (
            <>

              {/* Cycle summary */}
              <div className="mb-4 rounded-3xl border border-gray-800 bg-gray-900/60 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {cycleRenaming ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          autoFocus
                          className="w-56 rounded-xl border border-[#B4E3BD]/50 bg-gray-950 px-3 py-2 text-sm text-white outline-none"
                          value={cycleRenameValue}
                          onChange={(e) => setCycleRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameCycle();
                            if (e.key === "Escape") setCycleRenaming(false);
                          }}
                        />
                        <PrimaryButton
                          onClick={handleRenameCycle}
                          disabled={!cycleRenameValue.trim()}
                          className="!px-4 !py-2 !text-xs"
                        >
                          Save
                        </PrimaryButton>
                        <GhostButton onClick={() => setCycleRenaming(false)}>
                          Cancel
                        </GhostButton>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-xl font-bold text-white">
                          {selectedCycle.name}
                        </h2>

                        {selectedCycle.is_default && (
                          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#B4E3BD]/30 bg-[#B4E3BD]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#B4E3BD]">
                            <Ico name="star" size={11} />
                            Default · everyone
                          </span>
                        )}
                      </div>
                    )}

                    <p className="mt-1 text-sm text-gray-500">
                      {allProgrammed === null
                        ? "Counting programmed days…"
                        : `${programmedCount} of ${cycleDayCount} days programmed`}
                    </p>
                  </div>

                  {isCoach && !cycleRenaming && (
                    <div className="flex flex-wrap items-center gap-2">
                      <GhostButton
                        onClick={() => {
                          setCycleRenameValue(selectedCycle.name);
                          setCycleRenaming(true);
                        }}
                      >
                        <Ico name="pencil" size={13} />
                        Rename
                      </GhostButton>

                      <GhostButton onClick={handleAddDays}>
                        <Ico name="plus" size={13} />
                        {ADD_DAYS_STEP} days
                      </GhostButton>

                      <GhostButton onClick={handleRemoveDays} disabled={selectedCycle.day_count <= BLOCK_DAYS}>
                        <Ico name="down" size={13} />
                        {ADD_DAYS_STEP} days
                      </GhostButton>

                      <GhostButton danger onClick={() => setConfirmDeleteCycle(true)}>
                        <Ico name="trash" size={13} />
                        Delete
                      </GhostButton>

                      <GhostButton onClick={() => setConfirmDefault(selectedCycle)} disabled={defaultBusy}>
                        <Ico name="star" size={13} />
                        {selectedCycle.is_default ? "Remove default" : "Make default"}
                      </GhostButton>

                      {cycles.length > 1 && (
                        <GhostButton onClick={() => setAppendOpen(true)}>
                          <Ico name="layers" size={13} />
                          Append cycle
                        </GhostButton>
                      )}
                    </div>
                  )}
                </div>

                <div
                  className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-gray-800"
                  aria-hidden
                >
                  <div
                    className="h-full rounded-full bg-[#B4E3BD] transition-all duration-500"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>


              {/* Day slider */}
              <div className="mb-6">
                <DaySlider
                  key={selectedCycle.id}
                  first={win.from}
                  last={win.to}
                  total={cycleDayCount}
                  selected={selectedDayNumber}
                  programmed={programmedDays}
                  restDays={restDaySet}
                  onSelect={handleSelectDay}
                  onLoadPrev={() => loadBlock("prev")}
                  onLoadNext={() => loadBlock("next")}
                  loadingDir={blockLoading}
                  onAddDays={isCoach ? handleAddDays : undefined}
                  onDayMenu={isCoach ? openDayMenu : undefined}
                  menuDay={dayMenu?.day ?? null}
                  startDate={selectedCycle.start_date}
                  todayDay={todayDayNumber}
                  centerOn={centerTick}
                />
              </div>
              {isCoach && (
                <div className="-mt-3 mb-5 space-y-2">
                  {clipboard && (
                    <div className="flex items-center gap-2 rounded-2xl border border-[#B4E3BD]/20 bg-[#B4E3BD]/5 px-3.5 py-2 text-xs text-gray-300">
                      <Ico name="copy" size={13} className="shrink-0 text-[#B4E3BD]" />
                      <span className="min-w-0 flex-1 truncate">
                        Copied: <span className="font-semibold text-white">{clipboard.title}</span>
                        {" · "}{clipboard.fromCycleName}, day {clipboard.fromDay}
                      </span>
                      <button
                        type="button"
                        onClick={() => setClipboard(null)}
                        aria-label="Clear copied day"
                        className="shrink-0 rounded-full p-1 text-gray-500 transition hover:text-white"
                      >
                        <Ico name="x" size={12} />
                      </button>
                    </div>
                  )}
                  <p className="px-1 text-[11px] text-gray-600">
                    Right-click a day (or hold it on your phone) to add, delete, copy, paste, or set it as today&apos;s workout.
                  </p>
                </div>
              )}

              {renderWorkoutArea()}
            </>
          )}
        </div>
      </div>
    );
  }

  function renderNotificationsView() {
    return <NotificationsPanel state={notif} onOpen={openNotification} />;
  }
  function renderMessagesView() {
    if (!currentUser) return null;
    return <DirectMessagesPanel state={dms} currentUserId={currentUser.id} onOpenLogReply={openLogReply} />;
  }
  // Still checking the session, or we're mid-redirect to /login.
  if (locale !== "en") return null;
  if (!authChecked || !currentUser) {
    return (
      <main className="flex min-h-[calc(100vh-5rem)] items-center justify-center bg-gray-950 text-white">
        <p className="text-sm text-gray-400">
          {!authChecked ? "Checking your session…" : t("notLoggedIn")}
        </p>
      </main>
    );
  }

  return (
    <main
      data-dashboard-page
      className="relative flex min-h-screen bg-gray-950 pt-20 text-white lg:pt-0"
    >
      {/* Mobile dashboard logo */}
      <Link
        href="/"
        className="fixed left-1/2 top-2 z-[70] -translate-x-1/2 lg:hidden"
      >
        <Image
          src="/images/fdLogo.png"
          alt="FD Logo"
          width={72}
          height={72}
          priority
        />
      </Link>

      {renderSidebar()}

      <div className="min-w-0 flex-1">
        {/* Mobile top bar */}
        <div className="sticky top-20 z-30 flex items-center gap-3 border-b border-white/5 bg-gray-950/90 px-4 py-3 backdrop-blur-xl lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-gray-800 text-gray-300 transition hover:border-[#B4E3BD]/50 hover:text-[#B4E3BD]"
          >
            <Ico name="menu" size={18} />
            {(notif.unread > 0 || dms.unreadCount > 0) && <span className="absolute end-1 top-1 h-2.5 w-2.5 rounded-full bg-[#B4E3BD]" />}
          </button>
          <p className="text-sm font-semibold text-white">{viewTitle}</p>
        </div>

        {dashboardView === "home" && renderHomeView()}
        {dashboardView === "athletes" && renderAthletesView()}
        {dashboardView === "training-cycles" && renderTrainingCyclesView()}
        {dashboardView === "notifications" && renderNotificationsView()}
        {dashboardView === "messages" && renderMessagesView()}
      </div>

      {/* ───── Modals ────────────────────────────────────────────────── */}
      <MyRecordsModal open={recordsModalOpen} onClose={() => setRecordsModalOpen(false)} />

      {recordsFor && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setRecordsFor(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg">
            <RecordsEditor
              getUrl={`/athlete-records/${recordsFor.id}`}
              putUrl={`/athlete-records/${recordsFor.id}`}
              eyebrow={`@${recordsFor.username}`}
              title={recordsFor.full_name || recordsFor.username}
              subtitle="Editing this athlete's personal bests. Weight is measured in kilograms."
              onDone={() => setRecordsFor(null)}
              doneLabel="Close"
            />
          </div>
        </div>
      )}

      <LogWorkoutModal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        workoutId={selectedCycleWorkout?.id}
        sections={selectedCycleWorkout ? extractMovementsForLog(selectedCycleWorkout.sections) : []}
      />
      {isCoach && selectedCycle && (
        <CycleAthletesModal
          open={cycleAthletesModalOpen}
          onClose={() => { setCycleAthletesModalOpen(false); setLogTarget(null); }}
          cycleId={selectedCycle.id}
          cycleName={selectedCycle.name}
          preferredDay={selectedDayNumber}
          currentUserId={currentUser?.id}
          initialAthleteId={logTarget?.athleteId}
          initialWorkoutId={logTarget?.workoutId}
        />
      )}
      {isCoach && selectedCycle && (
        <AppendCycleModal
          open={appendOpen}
          onClose={() => setAppendOpen(false)}
          target={selectedCycle}
          cycles={cycles}
          onDone={handleAppended}
        />
      )}
      <WorkoutSectionModal
        open={sectionBuilderOpen}
        onClose={() => {
          setSectionBuilderOpen(false);
          setTimeout(() => setEditingSection(null), 200);
        }}
        onAdd={addStructuredSections}
        editSection={editingSection}
        onEdit={editingSection ? editStructuredSection : undefined}
      />
      <ConfirmDialog
        open={confirmRemoveSection !== null}
        title="Remove section"
        message="Are you sure you want to remove this section? This cannot be undone."
        confirmLabel="Remove"
        onConfirm={executeRemoveSection}
        onCancel={() => setConfirmRemoveSection(null)}
      />
      <ConfirmDialog
        open={confirmDeleteWorkout}
        title="Delete workout"
        message={`Delete the workout for day ${selectedDayNumber}? This cannot be undone.`}
        confirmLabel="Delete"
        onConfirm={deleteWorkout}
        onCancel={() => setConfirmDeleteWorkout(false)}
      />
      <ConfirmDialog
        open={confirmDeleteCycle}
        title="Delete cycle"
        message={`Delete “${selectedCycle?.name ?? "this cycle"}” and every workout in it? This cannot be undone.`}
        confirmLabel="Delete cycle"
        onConfirm={handleDeleteCycle}
        onCancel={() => setConfirmDeleteCycle(false)}
      />

      <ConfirmDialog
        open={confirmRemoveDays !== null}
        title="Remove days"
        message={
          confirmRemoveDays
            ? `Remove days ${confirmRemoveDays.newCount + 1}–${selectedCycle?.day_count ?? ""}? ${confirmRemoveDays.removing > 0
              ? `The ${confirmRemoveDays.removing} programmed ${confirmRemoveDays.removing === 1 ? "workout" : "workouts"} on those days, with the athletes' logs and comments on them, will be permanently deleted. `
              : confirmRemoveDays.removing === 0
                ? "Those days are empty. "
                : "Any workouts on those days, with their logs and comments, will be permanently deleted. "
            }This cannot be undone.`
            : ""
        }
        confirmLabel="Remove days"
        onConfirm={executeRemoveDays}
        onCancel={() => setConfirmRemoveDays(null)}
      />


      <ConfirmDialog
        open={confirmDefault !== null}
        title={confirmDefault?.is_default ? "Remove default cycle" : "Make default cycle"}
        message={
          confirmDefault?.is_default
            ? `“${confirmDefault.name}” will stop being shown to every athlete automatically. Athletes it was manually assigned to keep it.`
            : `Every athlete will see “${confirmDefault?.name ?? ""}” without being assigned.${cycles.find((c) => c.is_default && c.id !== confirmDefault?.id)
              ? ` It replaces “${cycles.find((c) => c.is_default)?.name}” as the default.`
              : ""
            }`
        }
        confirmLabel={confirmDefault?.is_default ? "Remove default" : "Make default"}
        onConfirm={handleConfirmDefault}
        onCancel={() => setConfirmDefault(null)}
      />

      {dayMenu && isCoach && selectedCycle && (
        <DayContextMenu
          key={`${dayMenu.day}-${dayMenu.x}-${dayMenu.y}`}
          day={dayMenu.day}
          dateLabel={
            selectedCycle.start_date
              ? `${formatJalali(dayNumberToIso(selectedCycle.start_date, dayMenu.day))}, ${formatWeekday(dayNumberToIso(selectedCycle.start_date, dayMenu.day))}`
              : null
          }
          isToday={todayDayNumber === dayMenu.day}
          anchor={{ x: dayMenu.x, y: dayMenu.y }}
          cycleName={selectedCycle.name}
          dayCount={cycleDayCount}
          maxDays={999}
          hasWorkout={!!cycleWorkouts[dayMenu.day]}
          workoutTitle={cycleWorkouts[dayMenu.day]?.title ?? null}
          clipboard={clipboard}
          busy={dayBusy}
          onClose={() => setDayMenu(null)}
          onSetToday={() => { const d = dayMenu.day; setDayMenu(null); handleSetDayToday(d); }}
          onInsert={() => { const d = dayMenu.day; setDayMenu(null); handleInsertDay(d); }}
          onCopy={() => { const d = dayMenu.day; setDayMenu(null); handleCopyDay(d); }}
          onPaste={() => { const d = dayMenu.day; setDayMenu(null); handlePasteDay(d); }}
          onDelete={() => { const d = dayMenu.day; setDayMenu(null); setConfirmDeleteDay(d); }}
        />
      )}

      <ConfirmDialog
        open={confirmDeleteDay !== null}
        title="Delete day"
        message={
          confirmDeleteDay === null
            ? ""
            : `Delete day ${confirmDeleteDay}${cycleWorkouts[confirmDeleteDay] ? ` (“${cycleWorkouts[confirmDeleteDay].title}”)` : ""
            }? ${confirmDeleteDay < cycleDayCount
              ? `Day ${confirmDeleteDay + 1} becomes day ${confirmDeleteDay}, and every later day moves back by one. `
              : ""
            }${cycleWorkouts[confirmDeleteDay]
              ? "The workout and the athletes' logs and comments on it are permanently deleted. "
              : ""
            }This cannot be undone.`
        }
        confirmLabel="Delete day"
        onConfirm={executeDeleteDay}
        onCancel={() => setConfirmDeleteDay(null)}
      />

      <ConfirmDialog
        open={confirmPasteDay !== null}
        title="Replace workout"
        message={
          confirmPasteDay === null
            ? ""
            : `Day ${confirmPasteDay} already has “${cycleWorkouts[confirmPasteDay]?.title ?? "a workout"}”. Replace it with “${clipboard?.title ?? ""}”?`
        }
        confirmLabel="Replace"
        onConfirm={() => { const d = confirmPasteDay; setConfirmPasteDay(null); if (d !== null) pasteDay(d); }}
        onCancel={() => setConfirmPasteDay(null)}
      />

      {menu && currentUser && (
        <AthleteContextMenu
          key={`${menu.athlete.id}-${menu.x}-${menu.y}`}
          athlete={menu.athlete}
          anchor={{ x: menu.x, y: menu.y }}
          actor={currentUser}
          onClose={closeMenu}
          onRoleChanged={handleRoleChanged}
          onAssignCycle={setAssignTarget}
          notify={notify}
        />
      )}
      <AssignCycleModal
        open={assignTarget !== null}
        onClose={() => setAssignTarget(null)}
        athlete={assignTarget}
        cycles={sortedCycles}
        notify={notify}
      />
      {toast && <ToastView key={toast.id} toast={toast} onClose={() => setToast(null)} />}
    </main>
  );
}