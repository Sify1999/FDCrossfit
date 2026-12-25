/**
 * Jalali (Iranian / Shamsi) calendar helpers.
 *
 * Dates travel to and from the API as plain Gregorian ISO strings
 * ("YYYY-MM-DD") and are converted here for display and the date picker.
 * Month names are the Finglish spellings used across the dashboard.
 *
 * The conversion is the well-known Jalaali algorithm (Borkowski / jalaali-js),
 * which matches the Iranian calendar for the supported year range.
 */

export const JALALI_MONTHS = [
  "Farvardin",
  "Ordibehesht",
  "Khordad",
  "Tir",
  "Mordad",
  "Shahrivar",
  "Mehr",
  "Aban",
  "Azar",
  "Dey",
  "Bahman",
  "Esfand",
] as const;

/** Week starts on Saturday (Iran). 0 = Saturday … 6 = Friday. */
export const JALALI_WEEKDAYS = ["Sa", "Su", "Mo", "Tu", "We", "Th", "Fr"] as const;

export type JalaliDate = { jy: number; jm: number; jd: number }; // jm: 1..12, jd: 1..31
export type GregorianDate = { gy: number; gm: number; gd: number }; // gm: 1..12, gd: 1..31

const div = (a: number, b: number) => Math.trunc(a / b);
const mod = (a: number, b: number) => a - Math.trunc(a / b) * b;

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394,
  2456, 3178,
];

function jalCal(jy: number, withoutLeap = false): { leap: number; gy: number; march: number } {
  const bl = BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jm = 0;
  let jump = 0;
  if (jy < jp || jy >= BREAKS[bl - 1]) {
    throw new RangeError(`Invalid Jalali year ${jy}`);
  }
  for (let i = 1; i < bl; i += 1) {
    jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  let leap = 0;
  if (!withoutLeap) {
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
  }
  return { leap, gy, march };
}

/** Gregorian date → Julian Day Number. */
function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

/** Julian Day Number → Gregorian date. */
function d2g(jdn: number): GregorianDate {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy, true);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): JalaliDate {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy, false);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) {
      return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function isJalaliLeapYear(jy: number): boolean {
  return jalCal(jy, false).leap === 0;
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): GregorianDate {
  return d2g(j2d(jy, jm, jd));
}

export function gregorianToJalali(gy: number, gm: number, gd: number): JalaliDate {
  return d2j(g2d(gy, gm, gd));
}

// ─── ISO date-string helpers (YYYY-MM-DD) ─────────────────────────────

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(iso: string): GregorianDate | null {
  const m = ISO_RE.exec(iso);
  if (!m) return null;
  const gy = Number(m[1]);
  const gm = Number(m[2]);
  const gd = Number(m[3]);
  if (gm < 1 || gm > 12 || gd < 1 || gd > 31) return null;
  // Reject impossible dates such as 2025-02-30.
  const d = new Date(Date.UTC(gy, gm - 1, gd));
  if (d.getUTCFullYear() !== gy || d.getUTCMonth() !== gm - 1 || d.getUTCDate() !== gd) return null;
  return { gy, gm, gd };
}

export function formatIsoDate(gy: number, gm: number, gd: number): string {
  return `${String(gy).padStart(4, "0")}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
}

/** Today's date in the browser's local timezone as YYYY-MM-DD. */
export function todayLocalIso(now: Date = new Date()): string {
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function isoToUtcMs(iso: string): number {
  const p = parseIsoDate(iso);
  if (!p) return NaN;
  return Date.UTC(p.gy, p.gm - 1, p.gd);
}

/** Add (or subtract) whole days to an ISO date. */
export function addDaysIso(iso: string, days: number): string {
  const ms = isoToUtcMs(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms + days * 86_400_000);
  return formatIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Whole days from `fromIso` to `toIso` (positive when `toIso` is later). */
export function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = isoToUtcMs(fromIso);
  const b = isoToUtcMs(toIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  return Math.round((b - a) / 86_400_000);
}

export function isoToJalali(iso: string): JalaliDate | null {
  const p = parseIsoDate(iso);
  if (!p) return null;
  return gregorianToJalali(p.gy, p.gm, p.gd);
}

export function jalaliToIso(jy: number, jm: number, jd: number): string {
  const g = jalaliToGregorian(jy, jm, jd);
  return formatIsoDate(g.gy, g.gm, g.gd);
}

export function jalaliMonthName(jm: number): string {
  return JALALI_MONTHS[jm - 1] ?? "";
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Monday" for an ISO date, or "" if invalid. Uses UTC so no timezone can shift the day. */
export function formatWeekday(iso: string): string {
  const p = parseIsoDate(iso);
  return p ? WEEKDAY_NAMES[new Date(Date.UTC(p.gy, p.gm - 1, p.gd)).getUTCDay()] : "";
}

/** "1 Dey" */
export function formatJalali(iso: string): string {
  const j = isoToJalali(iso);
  if (!j) return "";
  return `${j.jd} ${jalaliMonthName(j.jm)}`;
}

/** "1 Dey 1405" */
export function formatJalaliFull(iso: string): string {
  const j = isoToJalali(iso);
  if (!j) return "";
  return `${j.jd} ${jalaliMonthName(j.jm)} ${j.jy}`;
}

/** "Dey 1405" */
export function formatJalaliMonthYear(jy: number, jm: number): string {
  return `${jalaliMonthName(jm)} ${jy}`;
}

/**
 * The cycle date for a 1-based day number, given the cycle's start date.
 * Returns "" when the start date is missing/invalid.
 */
export function dayNumberToIso(startIso: string, dayNumber: number): string {
  if (!parseIsoDate(startIso)) return "";
  return addDaysIso(startIso, dayNumber - 1);
}

/** The 1-based day number of `dateIso` inside a cycle, or null when outside it. */
export function isoToDayNumber(
  startIso: string,
  dateIso: string,
  dayCount: number
): number | null {
  const diff = daysBetweenIso(startIso, dateIso);
  if (Number.isNaN(diff)) return null;
  const day = diff + 1;
  return day >= 1 && day <= dayCount ? day : null;
}

/** 0 = Saturday … 6 = Friday for a Jalali date. */
export function jalaliWeekday(jy: number, jm: number, jd: number): number {
  const g = jalaliToGregorian(jy, jm, jd);
  const sundayBased = new Date(Date.UTC(g.gy, g.gm - 1, g.gd)).getUTCDay(); // 0=Sun..6=Sat
  return (sundayBased + 1) % 7;
}
