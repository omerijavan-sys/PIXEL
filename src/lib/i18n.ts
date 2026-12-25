import { Capacitor } from "@capacitor/core";
import { createElement, Fragment, type ReactNode } from "react";
import { closestLanguage, LANGUAGES } from "@/lib/languages";
import { IS_LITE } from "@/lib/lite";

/**
 * PIXEL's languages. The English text in the code is also the key: tr("Save") shows the Swahili
 * from src/locales/sw.ts, or the English itself when there is none. Other languages come from
 * public/languages (see languages.ts).
 *
 * The words load before the app does (see main.tsx), so tr() also works in constants outside
 * components, and choosing another language reloads the page.
 */
export type Language = string;
type Vars = Record<string, string | number | false | null | undefined>;
type Words = Record<string, string>;

const KEY = "pixel-language", KEPT = "pixel-language-words";

/** The choice made on this device, or else the phone's own language. */
function preferred(): Language {
  if (typeof window === "undefined") return "en";
  try {
    const chosen = localStorage.getItem(KEY);
    if (chosen && Object.prototype.hasOwnProperty.call(LANGUAGES, chosen)) return chosen;
  } catch { /* storage is off */ }
  return closestLanguage(navigator.language ?? "en");
}

export const language: Language = preferred();
/** For dates: in PIXEL's language, with the digits the rest of PIXEL uses, or whatever the device uses. */
export const dateLocale = language === "en" ? undefined : `${language}-u-nu-latn`;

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

// The apps leave these files out to stay small, so they read the website's.
const files = Capacitor.isNativePlatform() || IS_LITE ? "https://omerijavan-sys.github.io/PIXEL/languages/" : `${import.meta.env?.BASE_URL ?? "/"}languages/`;

async function download(code: Language): Promise<Words> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15000);
  try {
    const response = await fetch(`${files}${code}.json`, { signal: stop.signal });
    if (!response.ok) throw new Error(`Language file: ${response.status}`);
    const next = await response.json() as Words;
    try { localStorage.setItem(KEPT, JSON.stringify([code, next])); } catch { /* full or off: downloaded each time */ }
    return next;
  } finally { clearTimeout(timer); }
}
function kept(code: Language): Words | null {
  try {
    const [saved, next] = JSON.parse(localStorage.getItem(KEPT) ?? "[]");
    return saved === code ? next : null;
  } catch { return null; }
}

export async function loadLanguage() {
  if (language === "en") return;
  try {
    if (language === "sw") {
      const [{ sw }, { swNotice, noticeInSwahili }] = await Promise.all([import("@/locales/sw"), import("@/locales/sw-setup")]);
      setWords(sw, swNotice);
      noticeWords = noticeInSwahili;
    } else {
      const saved = kept(language);
      const setup = import("@/locales/setup");
      const next = saved ?? await download(language);
      const { setDates, serverWords } = await setup;
      setDates(language);
      const server = serverWords(language, next);
      setWords(next, server.text);
      noticeWords = server.notice;
      if (saved) void download(language).catch(() => undefined); // newer words next time
    }
    document.documentElement.lang = language;
    if (LANGUAGES[language].rtl) document.documentElement.dir = "rtl";
  } catch (error) {
    console.error("[language] Could not load, so PIXEL stays in English", error);
  }
}

/** Fetches the language first, so choosing one without a connection changes nothing. */
export async function setLanguage(next: Language) {
  if (next !== "en" && next !== "sw" && !kept(next)) await download(next);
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
