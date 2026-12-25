import { setDefaultOptions, type Locale } from "date-fns";
import { enUS } from "date-fns/locale/en-US";
import { swahiliNotice } from "../../supabase/functions/pixel-push/notices-sw";

export { noticeInSwahili } from "../../supabase/functions/pixel-push/notices-sw";

/** Loaded only when PIXEL is in Swahili: dates, and text that comes from the database. */


/** "dakika 5", and with a suffix "dakika 5 zilizopita" or "baada ya dakika 5". The ending agrees with the noun. */
function distance(token: string, count: number, options?: { addSuffix?: boolean; comparison?: number }): string {
  const units: Record<string, [text: string, past: string]> = {
    lessThanXSeconds: [`chini ya sekunde ${count}`, "zilizopita"],
    xSeconds: [`sekunde ${count}`, count === 1 ? "iliyopita" : "zilizopita"],
    halfAMinute: ["nusu dakika", "iliyopita"],
    lessThanXMinutes: [count === 1 ? "chini ya dakika moja" : `chini ya dakika ${count}`, count === 1 ? "iliyopita" : "zilizopita"],
    xMinutes: [`dakika ${count}`, count === 1 ? "iliyopita" : "zilizopita"],
    hours: [`saa ${count}`, count === 1 ? "iliyopita" : "zilizopita"],
    days: [`siku ${count}`, count === 1 ? "iliyopita" : "zilizopita"],
    weeks: [`wiki ${count}`, count === 1 ? "iliyopita" : "zilizopita"],
    months: [count === 1 ? "mwezi 1" : `miezi ${count}`, count === 1 ? "uliopita" : "iliyopita"],
    years: [count === 1 ? "mwaka 1" : `miaka ${count}`, count === 1 ? "uliopita" : "iliyopita"],
  };
  const unit = units[token] ?? units[token.replace(/^(aboutX|overX|almostX|x)/, "").toLowerCase()];
  const about = token.startsWith("about") ? "takriban " : token.startsWith("over") ? "zaidi ya " : token.startsWith("almost") ? "karibu " : "";
  const text = about + unit[0];
  if (!options?.addSuffix) return text;
  return options.comparison && options.comparison > 0 ? `baada ya ${text}` : `${text} ${unit[1]}`;
}

const MONTHS = ["Januari", "Februari", "Machi", "Aprili", "Mei", "Juni", "Julai", "Agosti", "Septemba", "Oktoba", "Novemba", "Desemba"];
const DAYS = ["Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi"];
const SHORT_DAYS = ["Jpi", "Jtt", "Jnn", "Jtn", "Alh", "Ijm", "Jms"];
const DATES: Record<string, string> = { full: "EEEE, d MMMM yyyy", long: "d MMMM yyyy", medium: "d MMM yyyy", short: "dd/MM/yyyy" };

export const swahiliDates: Locale = {
  ...enUS,
  code: "sw",
  formatDistance: distance as Locale["formatDistance"],
  formatLong: {
    ...enUS.formatLong,
    date: ({ width } = {}) => DATES[width ?? "full"] ?? DATES.medium,
    dateTime: () => "{{date}}, {{time}}",
  },
  localize: {
    ...enUS.localize,
    ordinalNumber: (n) => String(n),
    month: (month, options) => (options?.width === "wide" || !options?.width ? MONTHS[month] : MONTHS[month].slice(0, 3)),
    day: (day, options) => (options?.width === "wide" || !options?.width ? DAYS[day] : SHORT_DAYS[day]),
  },
  options: { weekStartsOn: 1, firstWeekContainsDate: 1 },
};

setDefaultOptions({ locale: swahiliDates });

/** Database errors with a number in them. */
const PATTERNS: [RegExp, string][] = [
  [/^This call is full\. (\d+) people is the most for a video call\.$/, "Simu hii imejaa. Simu ya video inaweza kuwa na watu $1 tu."],
  [/^This call is full\. (\d+) people is the most for a voice call\.$/, "Simu hii imejaa. Simu ya sauti inaweza kuwa na watu $1 tu."],
  [/^You need (\d+) more tokens$/, "Unahitaji tokeni $1 zaidi"],
  [/^For security purposes, you can only request this after (\d+) seconds?\.?$/, "Kwa usalama, subiri sekunde $1 kabla ya kuomba tena."],
];

export function swNotice(text: string): string | null {
  for (const [pattern, swahili] of PATTERNS) if (pattern.test(text)) return text.replace(pattern, swahili);
  return swahiliNotice(text);
}
