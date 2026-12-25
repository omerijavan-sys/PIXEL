import { supabase } from "@/integrations/supabase/client";
import { closestLanguage, LANGUAGES } from "@/lib/languages";
import { language, tr, trText } from "@/lib/i18n";

/** What the pixel-dub function gives back: when each line is said (seconds), and the words. */
export interface DubLine { s: number; e: number; t: string }
export interface Dub { lines: DubLine[]; same: boolean }
export type DubKind = "post" | "reel";

const made = new Map<string, Dub>();
export async function loadDub(kind: DubKind, id: string, lang: string): Promise<Dub> {
  const key = `${id} ${lang}`;
  const kept = made.get(key);
  if (kept) return kept;
  const { data, error } = await supabase.functions.invoke("pixel-dub", { body: { kind, id, lang } });
  if (error) {
    const reason = await (error as { context?: Response }).context?.json?.().catch(() => null) as { error?: string } | null | undefined;
    throw new Error(reason?.error ? trText(reason.error) : tr("Couldn't dub this video. Try again."));
  }
  const dub: Dub = { lines: Array.isArray(data?.lines) ? data.lines : [], same: !!data?.same };
  made.set(key, dub);
  return dub;
}

/** The line being said at a moment, or -1 in a pause. A line stays until the next one or a second after its end. */
export function lineAt(lines: DubLine[], time: number): number {
  let low = 0, high = lines.length - 1, found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].s <= time) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  return found >= 0 && time <= lines[found].e + 1 ? found : -1;
}

/** How fast to say a line so it is over before the next one starts: from 0.95 to 1.6 times ordinary speech. */
export function pace(lines: DubLine[], index: number, from = lines[index].s): number {
  const room = Math.max(0.5, (lines[index + 1]?.s ?? lines[index].e + 1.5) - from);
  // Chinese, Japanese, Korean and the like say about 5 signs a second, alphabets about 15 letters.
  const signs = [...lines[index].t].reduce((sum, sign) => sum + (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(sign) ? 3 : 1), 0);
  return Math.min(1.6, Math.max(0.95, signs / 15 / room));
}

const KEY = "pixel-dub-language";
/** The language someone dubbed into last, or else the one PIXEL is in. */
export function dubLanguage(): string {
  try { const saved = localStorage.getItem(KEY); if (saved && Object.prototype.hasOwnProperty.call(LANGUAGES, saved)) return saved; } catch { /* private mode */ }
  return language === "en" && typeof navigator !== "undefined" ? closestLanguage(navigator.language ?? "en") : language;
}
export function rememberDubLanguage(code: string) { try { localStorage.setItem(KEY, code); } catch { /* private mode */ } }
