"""Shows the weekday with every cycle day: "Day 3, 26 Bahman, Monday".

Run from the repository root:  python apply_weekday.py
Display only: no database or API change. If anything doesn't match, nothing is written.
"""

from pathlib import Path

EDITS: dict[str, list[tuple[str, str]]] = {}

EDITS["frontend/src/lib/jalali.ts"] = [
    ('/** "1 Dey" */',
     'const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];\n\n'
     '/** "Monday" for an ISO date, or "" if invalid. Uses UTC so no timezone can shift the day. */\n'
     "export function formatWeekday(iso: string): string {\n"
     "  const p = parseIsoDate(iso);\n"
     '  return p ? WEEKDAY_NAMES[new Date(Date.UTC(p.gy, p.gm - 1, p.gd)).getUTCDay()] : "";\n'
     "}\n\n"
     '/** "1 Dey" */'),
]

EDITS["frontend/src/app/[locale]/dashboard/page.tsx"] = [
    ("  formatJalaliFull,\n  isoToJalali,\n",
     "  formatJalaliFull,\n  formatWeekday,\n  isoToJalali,\n"),
    # Day slider
    ("          const fullDate = j ? `${j.jd} ${jalaliMonthName(j.jm)} ${j.jy}` : `Day ${day}`;",
     "          const weekday = formatWeekday(iso);\n"
     "          const fullDate = j ? `Day ${day}, ${j.jd} ${jalaliMonthName(j.jm)} ${j.jy}, ${weekday}` : `Day ${day}`;"),
    ("                {j ? j.jd : day}\n              </span>\n",
     "                {j ? j.jd : day}\n              </span>\n"
     "              {weekday && (\n"
     '                <span className="mt-1 text-[10px] font-semibold leading-none opacity-70">\n'
     "                  {weekday.slice(0, 3)}\n"
     "                </span>\n"
     "              )}\n"),
    # Workout header
    ('    const selectedDateFull = selectedDayIso ? formatJalaliFull(selectedDayIso) : "";',
     '    const selectedDateFull = selectedDayIso ? formatJalaliFull(selectedDayIso) : "";\n'
     "    const dayHeading = [`Day ${selectedDayNumber}`, selectedDateLabel, formatWeekday(selectedDayIso)]\n"
     "      .filter(Boolean)\n"
     '      .join(", ");'),
    ('<div className="px-1">', '<div className="min-w-0 px-1">'),
    ("                {selectedDateLabel || `Day ${selectedDayNumber}`}\n",
     "                {dayHeading}\n"),
    ('              Day {selectedDayNumber}\n              {selectedDateFull ? ` · ${selectedDateFull}` : ""} · {selectedCycle.name}\n',
     '              {selectedDateFull ? `${selectedDateFull} · ` : ""}{selectedCycle.name}\n'),
    ("{selectedDateLabel ? `${selectedDateLabel} has no workout yet` : `Day ${selectedDayNumber} has no workout yet`}",
     "{dayHeading} has no workout yet"),
    # Right-click / long-press menu
    ("            selectedCycle.start_date ? formatJalali(dayNumberToIso(selectedCycle.start_date, dayMenu.day)) : null\n",
     "            selectedCycle.start_date\n"
     "              ? `${formatJalali(dayNumberToIso(selectedCycle.start_date, dayMenu.day))}, ${formatWeekday(dayNumberToIso(selectedCycle.start_date, dayMenu.day))}`\n"
     "              : null\n"),
]


def main() -> None:
    root = Path.cwd()
    problems: list[str] = []
    output: dict[str, bytes] = {}
    for rel, edits in EDITS.items():
        path = root / rel
        if not path.is_file():
            problems.append(f"{rel}: not found (run from the repository root)")
            continue
        raw = path.read_bytes().decode("utf-8")
        crlf = "\r\n" in raw
        text = raw.replace("\r\n", "\n")
        if "formatWeekday" in text:
            problems.append(f"{rel}: already updated")
            continue
        for old, new in edits:
            found = text.count(old)
            if found != 1:
                problems.append(f"{rel}: expected 1 match, found {found}: {old.strip()[:60]!r}")
                continue
            text = text.replace(old, new)
        output[rel] = (text.replace("\n", "\r\n") if crlf else text).encode("utf-8")

    if problems:
        print("Nothing was changed:")
        for p in problems:
            print("  -", p)
        raise SystemExit(1)
    for rel, data in output.items():
        (root / rel).write_bytes(data)
        print("wrote", rel)


if __name__ == "__main__":
    main()
