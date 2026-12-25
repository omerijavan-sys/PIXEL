import { createElement, Fragment, type ReactNode } from "react";

/**
 * PIXEL's languages. The English text in the code is also the key: tr("Save") shows the Swahili
 * from src/locales/sw.ts, or the English itself when there is none.
 *
 * The words load before the app does (see main.tsx), so tr() also works in constants outside
 * components, and choosing another language reloads the page.
 */
export const LANGUAGES = { en: "English", sw: "Kiswahili" } as const;
export type Language = keyof typeof LANGUAGES;
type Vars = Record<string, string | number | false | null | undefined>;

const KEY = "pixel-language";

/** The choice made on this device, or else the phone's own language. */
function preferred(): Language {
  if (typeof window === "undefined") return "en";
  try {
    const chosen = localStorage.getItem(KEY);
    if (chosen && chosen in LANGUAGES) return chosen as Language;
  } catch { /* storage is off */ }
  return /^sw\b/i.test(navigator.language ?? "") ? "sw" : "en";
}

export const language: Language = preferred();
/** For dates: Swahili month names, or whatever the device uses. */
export const dateLocale = language === "sw" ? "sw" : undefined;

let words: Record<string, string> | null = null;
let fromServer: ((text: string) => string | null) | null = null;
type Notice = { type: string; title: string; body: string | null };
let noticeWords: (<T extends Notice>(notice: T) => T) | null = null;

/** A notification with PIXEL's words translated and people's own words left alone. */
export const inMyLanguage = <T extends Notice>(notice: T): T => (noticeWords ? noticeWords(notice) : notice);

/** Tests, and loadLanguage(), hand over the words here. */
export function setWords(next: Record<string, string> | null, server: typeof fromServer = null) {
  words = next;
  fromServer = server;
}

export async function loadLanguage() {
  if (language === "en") return;
  try {
    const [{ sw }, { swNotice, noticeInSwahili }] = await Promise.all([import("@/locales/sw"), import("@/locales/sw-setup")]);
    setWords(sw, swNotice);
    noticeWords = noticeInSwahili;
    document.documentElement.lang = language;
  } catch (error) {
    console.error("[language] Could not load, so PIXEL stays in English", error);
  }
}

export function setLanguage(next: Language) {
  try { localStorage.setItem(KEY, next); } catch { /* storage is off */ }
  window.location.reload();
}

/** The translation, with any spaces around the text kept. */
function find(text: string): string | null {
  if (!words) return null;
  const key = text.trim();
  return Object.prototype.hasOwnProperty.call(words, key) ? text.replace(key, () => words![key]) : null;
}
const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name] || (vars[name] === 0 ? 0 : "")) : all)) : text);

/**
 * Text written in the code: tr("{count} posts", { count }). Never pass something a person wrote.
 * Where one English word needs two translations, say which is meant after ##: tr("Post##button").
 */
export function tr(text: string, vars?: Vars): string {
  return fill(find(text) ?? text.replace(/##\w+$/, ""), vars);
}

/** Text from the database that isn't known in advance: its errors and notices. Unknown text stays as it is. */
export function trText<T extends string | null | undefined>(text: T): T {
  if (!text || !words) return text;
  return ((find(text) ?? fromServer?.(text)) || text) as T;
}

/** A sentence with links or bold words in it: trRich("Read the <a>rules</a>.", { a: (words) => <Link …>{words}</Link> }). */
export function trRich(text: string, tags: Record<string, (inner: string) => ReactNode>, vars?: Vars): ReactNode[] {
  return tr(text).split(/(<(\w+)>.*?<\/\2>)/).filter((_, i) => i % 3 !== 2).map((part, i) => {
    const tag = /^<(\w+)>(.*)<\/\1>$/.exec(part);
    return createElement(Fragment, { key: i }, tag && tags[tag[1]] ? tags[tag[1]](fill(tag[2], vars)) : fill(part, vars));
  });
}
