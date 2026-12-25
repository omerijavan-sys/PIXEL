import { useEffect, useSyncExternalStore } from "react";
import { tr } from "@/lib/i18n";

/**
 * PIXEL Lite: the same app built with VITE_LITE=true, for low-end phones and small data plans.
 * Every check is on this constant, so the full PIXEL build drops the Lite-only code.
 */
export const IS_LITE = import.meta.env.VITE_LITE === "true";

export const APP_NAME = IS_LITE ? tr("PIXEL Lite") : "PIXEL";

/** "wifi" means only while on Wi-Fi; Android tells the app which network it is on. */
export type AutoLoad = "always" | "wifi" | "never";

export type LiteSettings = {
  /** Videos in the feed and Reels start by themselves. */
  videos: AutoLoad;
  /** Photos in posts load by themselves; otherwise a tap loads each one. */
  photos: AutoLoad;
};

export const LITE_DEFAULTS: LiteSettings = { videos: "never", photos: "always" };

const KEY = "pixel-lite-settings";
const listeners = new Set<() => void>();
let current: LiteSettings = read();

function read(): LiteSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<LiteSettings>;
    const pick = (v: unknown, fallback: AutoLoad): AutoLoad => (v === "always" || v === "wifi" || v === "never" ? v : fallback);
    return { videos: pick(saved.videos, LITE_DEFAULTS.videos), photos: pick(saved.photos, LITE_DEFAULTS.photos) };
  } catch {
    return { ...LITE_DEFAULTS };
  }
}

export function setLiteSettings(next: Partial<LiteSettings>) {
  current = { ...current, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode: keep for this visit */ }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useLiteSettings(): LiteSettings {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

type NetInfo = { type?: string; saveData?: boolean; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
const connection = (): NetInfo | undefined => (navigator as Navigator & { connection?: NetInfo }).connection;

/** True only when the phone says it is on Wi-Fi (or a wired network). Unknown counts as mobile data. */
export function onWifi(): boolean {
  const type = connection()?.type;
  return type === "wifi" || type === "ethernet";
}

function useNetworkVersion() {
  return useSyncExternalStore(
    (fn) => {
      const c = connection();
      c?.addEventListener?.("change", fn);
      return () => c?.removeEventListener?.("change", fn);
    },
    () => `${connection()?.type ?? ""}|${connection()?.saveData ? 1 : 0}`,
    () => "",
  );
}

export function allowed(setting: AutoLoad): boolean {
  if (setting === "always") return true;
  if (setting === "wifi") return onWifi();
  return false;
}

/**
 * Whether this kind of media may load without a tap. Always true in full PIXEL.
 * In Lite it follows the Data saver choices in Settings.
 */
export function useAutoLoad(kind: keyof LiteSettings): boolean {
  const settings = useLiteSettings();
  useNetworkVersion();
  if (!IS_LITE) return true;
  return allowed(settings[kind]);
}

/** Marks the page as Lite so index.css can switch off blur and heavy animation. */
export function useLiteDocumentClass() {
  useEffect(() => {
    if (IS_LITE) document.documentElement.classList.add("lite");
  }, []);
}

/**
 * Lite uploads photos at a size that still looks sharp on a phone: at most 1280 px on the long side,
 * as JPEG. GIFs and small files go up untouched, and so does anything the phone can't redraw.
 */
export async function shrinkPhoto(file: File | Blob, maxSide = 1280, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.size < 200 * 1024) return file;
  try {
    const bitmap = await loadBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap as CanvasImageSource, 0, 0, width, height);
    if ("close" in bitmap && typeof bitmap.close === "function") bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    canvas.width = canvas.height = 0; // give the memory back straight away on small phones
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file); } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
