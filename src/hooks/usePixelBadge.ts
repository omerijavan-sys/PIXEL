import { useEffect, useState } from "react";
import { db } from "@/lib/db";
import type { Effect, PlanId } from "@/lib/plans";

export interface BadgeInfo { plan: PlanId | null; verified: boolean; accent: string | null; effect: Effect | null; name_style?: string | null; title?: string | null; sky?: string | null; blue?: boolean; cover_video?: string | null }

const cache = new Map<string, BadgeInfo | null>();
const waiting = new Map<string, ((badge: BadgeInfo | null) => void)[]>();
const listeners = new Set<() => void>();
let timer: number | undefined;

/** Names on a page ask one by one; they are looked up together. */
async function flush() {
  timer = undefined;
  const batch = [...waiting].slice(0, 200);
  batch.forEach(([id]) => waiting.delete(id));
  if (waiting.size) timer = window.setTimeout(() => void flush(), 0);
  const { data, error } = await db.rpc("pixel_badges", { _ids: batch.map(([id]) => id) });
  if (error) console.error("[badges] Could not load badges", error);
  const found = new Map((error ? [] : (data as (BadgeInfo & { id: string })[] | null) ?? []).map((row) => [row.id, row]));
  for (const [id, callbacks] of batch) {
    const badge = found.get(id) ?? null;
    if (!error) cache.set(id, badge);
    callbacks.forEach((callback) => callback(badge));
  }
}

function lookup(id: string) {
  if (cache.has(id)) return Promise.resolve(cache.get(id) ?? null);
  return new Promise<BadgeInfo | null>((resolve) => {
    waiting.set(id, [...(waiting.get(id) ?? []), resolve]);
    timer ??= window.setTimeout(() => void flush(), 30);
  });
}

/** Call after someone's plan, style or shop item changed, so every name on screen catches up. */
export function refreshBadge(id: string) {
  cache.delete(id);
  listeners.forEach((listener) => listener());
}

export function usePixelBadge(userId: string | null | undefined) {
  const [badge, setBadge] = useState<BadgeInfo | null>(null);
  useEffect(() => {
    setBadge(null);
    if (!userId) return;
    let active = true;
    const load = () => void lookup(userId).then((found) => { if (active) setBadge(found); });
    load();
    listeners.add(load);
    return () => { active = false; listeners.delete(load); };
  }, [userId]);
  return badge;
}
