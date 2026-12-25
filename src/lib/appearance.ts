import { useSyncExternalStore } from "react";

/** How PIXEL looks on this device. Kept on the device and applied before the first screen (main.tsx). */
export type Theme = "pixel" | "midnight" | "forest" | "sunset" | "graphite";
export type TextSize = "small" | "medium" | "large" | "largest";
export type Appearance = { theme: Theme; text: TextSize; calm: boolean };

export const THEMES: Theme[] = ["pixel", "midnight", "forest", "sunset", "graphite"];
/** Sizes are in rem, so changing the page's own font size scales all text. */
export const TEXT_SIZES: Record<TextSize, string> = { small: "93.75%", medium: "100%", large: "112.5%", largest: "125%" };

const KEY = "pixel-appearance";
const listeners = new Set<() => void>();

/** Until someone chooses, PIXEL is as calm as the phone asks apps to be. */
const phoneWantsCalm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function readAppearance(saved: string | null, calm = false): Appearance {
  let choice: Partial<Appearance> = {};
  try { choice = (JSON.parse(saved || "{}") ?? {}) as Partial<Appearance>; } catch { /* damaged: use the defaults */ }
  return {
    theme: THEMES.includes(choice.theme as Theme) ? choice.theme as Theme : "pixel",
    text: Object.keys(TEXT_SIZES).includes(choice.text as string) ? choice.text as TextSize : "medium",
    calm: typeof choice.calm === "boolean" ? choice.calm : calm,
  };
}

const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
let current = readAppearance(stored(), phoneWantsCalm());

export function applyAppearance() {
  const { dataset, style } = document.documentElement;
  if (current.theme === "pixel") delete dataset.theme; else dataset.theme = current.theme;
  if (current.calm) dataset.calm = ""; else delete dataset.calm;
  style.fontSize = current.text === "medium" ? "" : TEXT_SIZES[current.text];
}

export function setAppearance(next: Partial<Appearance>) {
  current = { ...current, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode: keep for this visit */ }
  applyAppearance();
  listeners.forEach((fn) => fn());
}

export const useAppearance = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => current, () => current);
