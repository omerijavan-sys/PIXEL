import { dateLocale, tr } from "@/lib/i18n";
/** Aura Seasons. The database decides every number (20261226090000_pixel_aura.sql); this only names and draws them. */
export type StageId = "dim" | "glow" | "radiant" | "mythic" | "eternal";

export const STAGES: { id: StageId; name: string; from: number; tokens: number; colours: [string, string] }[] = [
  { id: "dim", name: tr("Dim"), from: 0, tokens: 0, colours: ["#52525b", "#27272a"] },
  { id: "glow", name: tr("Glow"), from: 15, tokens: 15, colours: ["#fde68a", "#f59e0b"] },
  { id: "radiant", name: tr("Radiant"), from: 50, tokens: 40, colours: ["#f9a8d4", "#db2777"] },
  { id: "mythic", name: tr("Mythic"), from: 150, tokens: 100, colours: ["#c4b5fd", "#6d28d9"] },
  { id: "eternal", name: tr("Eternal"), from: 400, tokens: 200, colours: ["#a5f3fc", "#0ea5e9"] },
];
export const stageOf = (id: string) => STAGES.find((stage) => stage.id === id) ?? STAGES[0];

/** The stage after this one, and how far along the way to it (0 to 1). */
export function nextStage(aura: number) {
  const next = STAGES.find((stage) => stage.from > aura);
  if (!next) return null;
  const from = STAGES[STAGES.indexOf(next) - 1].from;
  return { stage: next, needs: next.from - aura, progress: (aura - from) / (next.from - from) };
}

/** "2026-12-01" as "December" or "December 2026", whatever the device's time zone. */
export const monthName = (month: string, withYear = false) =>
  new Date(`${month}T00:00:00Z`).toLocaleDateString(dateLocale, { month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

export interface Trophy { month: string; stage: StageId; place: number | null; aura?: number; tokens?: number }
export interface MyAura {
  month: string; ends_at: string; joined: boolean; barred: boolean; aura: number; people: number; stage: StageId;
  gifts_left: number; can_give: boolean; tokens: number; trophies: Trophy[];
  league: { id: string; username: string; avatar_url: string | null; aura: number; stage: StageId; place: number }[];
}
