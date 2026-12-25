/** Helpers for dates people type as day, month and year. */

import { format } from "date-fns";
import { dateLocale, language } from "@/lib/i18n";

export type DateParts = { day: string; month: string; year: string };

export const emptyParts: DateParts = { day: "", month: "", year: "" };

/** Splits "YYYY-MM-DD" into the parts shown in the boxes. */
export function toParts(iso: string): DateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return emptyParts;
  return { year: match[1], month: String(Number(match[2])), day: String(Number(match[3])) };
}

/** "YYYY-MM-DD" for a real calendar date, or "" while the parts are incomplete or impossible (like 31 February). */
export function fromParts({ day, month, year }: DateParts): string {
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) return "";
  const d = Number(day), m = Number(month), y = Number(year);
  if (m < 1 || m > 12 || d < 1) return "";
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > lastDay) return "";
  return `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Whether a "YYYY-MM-DD" date sits between min and max (both optional, inclusive). */
export function inRange(iso: string, min?: string, max?: string): boolean {
  return Boolean(iso) && (!min || iso >= min) && (!max || iso <= max);
}

/** Today's date where the phone is, as "YYYY-MM-DD". */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Full years between a "YYYY-MM-DD" birth date and today ("YYYY-MM-DD"). */
export function ageOn(birth: string, today: string): number {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** "3 March 1995", so a typed date can be read back before it is saved. */
export function spellDate(iso: string): string {
  if (!toParts(iso).day) return "";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(dateLocale ?? "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** "Fri, 25 Dec · 3:00 PM", in the order each language puts it. */
export const shortEventTime = (date: Date): string => (language === "en" || language === "sw" ? format(date, "EEE, d MMM · h:mm a")
  : date.toLocaleString(dateLocale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));
