import { setDefaultOptions, type Locale } from "date-fns";
import { enUS } from "date-fns/locale/en-US";
import { noticeMatcher, noticeWith, type Words } from "../../supabase/functions/pixel-push/notices-sw";

/** Loaded for every language but English and Swahili: dates from what the browser knows, and text that comes from the database. */

const UNITS: [RegExp, Intl.RelativeTimeFormatUnit][] = [
  [/seconds/i, "second"], [/minutes/i, "minute"], [/hours/i, "hour"], [/days/i, "day"], [/weeks/i, "week"], [/months/i, "month"], [/years/i, "year"],
];
const PATTERNS: Record<string, string> = { zh: "y年M月d日", ja: "y年M月d日", ko: "y년 M월 d일", hu: "y. MMM d." };

export function datesIn(language: string): Locale {
  const tag = `${language}-u-nu-latn`;
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "always" });
  const say = (options: Intl.DateTimeFormatOptions, date: number) => new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).format(date);
  const width = (options?: { width?: string }) => (!options?.width || options.width === "wide" ? "long" : options.width === "narrow" ? "narrow" : "short");
  const date = PATTERNS[language.split("-")[0]];
  return {
    ...enUS,
    code: language,
    formatDistance: ((token: string, count: number, options?: { addSuffix?: boolean; comparison?: number }) => {
      const [, unit] = UNITS.find(([name]) => name.test(token)) ?? UNITS[0];
      const number = token === "halfAMinute" ? 30 : count;
      if (options?.addSuffix) return relative.format(options.comparison && options.comparison > 0 ? number : -number, unit);
      return new Intl.NumberFormat(tag, { style: "unit", unit, unitDisplay: "long" }).format(number);
    }) as Locale["formatDistance"],
    formatLong: {
      ...enUS.formatLong,
      date: ({ width } = {}) => (width === "short" ? "dd/MM/yyyy" : date ?? (width === "full" ? "EEEE, d MMMM y" : width === "long" ? "d MMMM y" : "d MMM y")),
      dateTime: () => "{{date}}, {{time}}",
    },
    localize: {
      ...enUS.localize,
      ordinalNumber: (number) => String(number),
      month: (month, options) => say({ month: width(options) }, Date.UTC(2026, month, 1)),
      day: (day, options) => say({ weekday: width(options) }, Date.UTC(2026, 1, 1 + day)), // 1 February 2026 was a Sunday
      dayPeriod: (period) => new Intl.DateTimeFormat(tag, { hour: "numeric", hour12: true, timeZone: "UTC" })
        .formatToParts(Date.UTC(2026, 0, 1, ["am", "midnight", "morning"].includes(period) ? 9 : 15)).find((part) => part.type === "dayPeriod")?.value ?? period,
    },
    options: { weekStartsOn: 1, firstWeekContainsDate: 1 },
  };
}

export const setDates = (language: string) => setDefaultOptions({ locale: datesIn(language) });

export function serverWords(language: string, words: Words) {
  const find = noticeMatcher(language, words);
  const text = (english: string) => find(english) ?? find(english.replace(/ seconds?\.?$/, " seconds."));
  return { text, notice: <T extends { type: string; title: string; body: string | null }>(notice: T) => noticeWith(notice, find) };
}
