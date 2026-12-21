"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "./useScrollLock";

export type DayClipboard = {
  title: string;
  coachName: string | null;
  sections: any[];
  fromCycleName: string;
  fromDay: number;
  isRestDay?: boolean;
};

type Props = {
  day: number;
  /** Human date of this day, e.g. "10 Dey 1405" */
  dateLabel?: string | null;
  /** Is this day already today's workout? */
  isToday?: boolean;
  anchor: { x: number; y: number };
  cycleName: string;
  dayCount: number;
  maxDays: number;
  hasWorkout: boolean;
  workoutTitle: string | null;
  clipboard: DayClipboard | null;
  busy: boolean;
  onClose: () => void;
  onSetToday?: () => void;
  onInsert: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDelete: () => void;
};

type IconKind = "plus" | "copy" | "paste" | "trash" | "today";

const ICONS: Record<IconKind, string> = {
  plus: "M12 5v14M5 12h14",
  copy: "M11 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  paste: "M9 4h6M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1ZM8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 12h6M9 16h4",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-.9 12.1A2 2 0 0 1 16.1 20H7.9a2 2 0 0 1-2-1.9L5 6",
  today:
    "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 15l2 2 4-4",
};

function MenuIcon({ kind, className = "" }: { kind: IconKind; className?: string }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICONS[kind]} />
    </svg>
  );
}

const MENU_W = 288;
const GRACE_MS = 300; // ignore the finger-lift that follows a long-press

/**
 * Menu for one day of the slider.
 *   desktop: a floating menu at the cursor (right-click)
 *   phone:   a bottom sheet with big touch targets (long-press)
 *
 * Only coaches can open this menu (the dashboard never passes `onDayMenu` to
 * athletes), so coach-only actions such as "Set as today's workout" live here.
 */
export default function DayContextMenu({
  day,
  dateLabel,
  isToday = false,
  anchor,
  cycleName,
  dayCount,
  maxDays,
  hasWorkout,
  workoutTitle,
  clipboard,
  busy,
  onClose,
  onSetToday,
  onInsert,
  onCopy,
  onPaste,
  onDelete,
}: Props) {
  const [isSheet] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  useBodyScrollLock(isSheet);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const openedAt = useRef(Date.now());
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Desktop: clamp inside the viewport.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (!isSheet) {
      const m = 8;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setPos({
        left: Math.max(m, Math.min(anchor.x, window.innerWidth - w - m)),
        top: Math.max(m, Math.min(anchor.y, window.innerHeight - h - m)),
      });
    }
    el.querySelector<HTMLElement>("[data-item]:not([disabled])")?.focus({ preventScroll: true });
  }, [anchor.x, anchor.y, isSheet]);

  // Close on Escape, outside press (desktop), scroll (desktop), resize, blur.
  useEffect(() => {
    const recently = () => Date.now() - openedAt.current < GRACE_MS;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    function onPointerDown(e: PointerEvent) {
      if (isSheet) return; // the sheet has its own backdrop
      if (rootRef.current?.contains(e.target as Node)) return;
      onClose();
    }
    function onScroll(e: Event) {
      if (isSheet || recently()) return;
      if (rootRef.current?.contains(e.target as Node)) return;
      onClose();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [isSheet, onClose]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const root = rootRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-item]:not([disabled])"));
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    }
  }

  const canInsert = dayCount < maxDays;
  const canDelete = dayCount > 1;
  const dayWithDate = dateLabel ? `Day ${day} (${dateLabel})` : `Day ${day}`;

  const items: {
    key: string;
    icon: IconKind;
    label: string;
    hint: string;
    disabled: boolean;
    danger?: boolean;
    dividerBefore?: boolean;
    onSelect: () => void;
  }[] = [
      ...(onSetToday
        ? [
          {
            key: "today",
            icon: "today" as const,
            label: "Set as today's workout",
            hint: isToday
              ? "This day is already today"
              : `${dayWithDate} becomes today — every other day shifts to match`,
            disabled: isToday,
            onSelect: onSetToday,
          },
        ]
        : []),
      {
        key: "insert",
        icon: "plus",
        label: "Add a new day",
        hint: canInsert
          ? `Empty day ${day + 1} — later days move forward by one`
          : `A cycle can have at most ${maxDays} days`,
        disabled: !canInsert,
        onSelect: onInsert,
      },
      {
        key: "copy",
        icon: "copy",
        label: "Copy day",
        hint: hasWorkout ? workoutTitle || "Copy this workout" : "Nothing to copy — this day is empty",
        disabled: !hasWorkout,
        onSelect: onCopy,
      },
      {
        key: "paste",
        icon: "paste",
        label: "Paste day",
        hint: clipboard
          ? `${hasWorkout ? "Replaces day" : "Fills day"} ${day} with “${clipboard.title}”`
          : "Copy a day first",
        disabled: !clipboard,
        onSelect: onPaste,
      },
      {
        key: "delete",
        icon: "trash",
        label: "Delete day",
        hint: canDelete ? `Later days move back by one` : "A cycle needs at least one day",
        disabled: !canDelete,
        danger: true,
        onSelect: onDelete,
      },
    ];

  const header = (
    <div className="px-3 pb-2.5 pt-2">
      <p className="text-sm font-semibold text-white">
        Day {day}
        {dateLabel && (
          <span className="ml-2 rounded-full bg-[#B4E3BD]/10 px-2 py-0.5 text-[11px] font-semibold text-[#B4E3BD]">
            {dateLabel}
          </span>
        )}
      </p>
      <p className="truncate text-[11px] text-gray-500">
        {cycleName}
        {hasWorkout && workoutTitle ? ` · ${workoutTitle}` : ""}
      </p>
    </div>
  );

  const list = (
    <>
      {items.map((it) => (
        <div key={it.key}>
          {it.danger && <div className="mx-2 my-1.5 h-px bg-white/10" />}
          <button
            type="button"
            role="menuitem"
            data-item
            disabled={it.disabled || busy}
            onClick={it.onSelect}
            className={`flex w-full items-center gap-3 rounded-xl px-3 text-left outline-none transition disabled:cursor-not-allowed disabled:opacity-40 ${isSheet ? "py-3.5" : "py-2.5"
              } ${it.danger
                ? "text-red-400 hover:bg-red-950/30 focus-visible:bg-red-950/30"
                : "text-gray-200 hover:bg-white/5 focus-visible:bg-white/5"
              }`}
          >
            <MenuIcon kind={it.icon} className={`shrink-0 ${it.danger ? "text-red-400" : "text-[#B4E3BD]"}`} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{it.label}</span>
              <span className={`block truncate text-[11px] font-normal ${it.danger ? "text-red-400/60" : "text-gray-500"}`}>
                {it.hint}
              </span>
            </span>
          </button>
        </div>
      ))}
    </>
  );

  const content = isSheet ? (
    <>
      <div
        className="fixed inset-0 z-[199] bg-black/60 animate-[fadeIn_0.15s_ease-out]"
        onClick={() => {
          if (Date.now() - openedAt.current > GRACE_MS) onClose();
        }}
      />
      <div
        ref={rootRef}
        role="menu"
        aria-label={`Actions for day ${day}`}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        onContextMenu={(e) => e.preventDefault()}
        className="fixed inset-x-0 bottom-0 z-[200] rounded-t-3xl border border-white/10 bg-[#141414] p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl shadow-black/60 outline-none animate-[fadeIn_0.15s_ease-out]"
      >
        <div className="mx-auto mb-2 mt-1 h-1 w-10 rounded-full bg-white/15" aria-hidden />
        {header}
        <div className="mx-2 mb-1.5 h-px bg-white/10" />
        {list}
      </div>
    </>
  ) : (
    <div
      ref={rootRef}
      dir="ltr"
      role="menu"
      aria-label={`Actions for day ${day}`}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        width: MENU_W,
        left: pos?.left ?? anchor.x,
        top: pos?.top ?? anchor.y,
        visibility: pos ? "visible" : "hidden",
      }}
      className="fixed z-[200] rounded-2xl border border-white/10 bg-[#141414]/95 p-1.5 shadow-2xl shadow-black/60 outline-none backdrop-blur-xl animate-[fadeIn_0.12s_ease-out]"
    >
      {header}
      <div className="mx-2 mb-1.5 h-px bg-white/10" />
      {list}
    </div>
  );

  return createPortal(content, document.body);
}
