import type { Track } from "@/contexts/MusicPlayerContext";

/** A shuffled copy (Fisher-Yates). With a seed it comes out the same each time, so a day's mix stays put. */
export function shuffled<T>(list: T[], seed?: number): T[] {
  let s = seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Smart shuffle: the list shuffled, with a suggested song like the ones around it after every three.
 * Suggested songs are marked, so the player can show where they came from.
 */
export function smartShuffle(list: Track[], suggestions: Track[], first?: Track, seed?: number): Track[] {
  const mine = shuffled(list.filter((t) => t.id !== first?.id), seed);
  const have = new Set(list.map((t) => t.id));
  const extra = suggestions.filter((t) => !have.has(t.id)).map((t) => ({ ...t, suggested: true }));
  const out: Track[] = first ? [first] : [];
  for (let i = 0, e = 0; i < mine.length; i++) {
    out.push(mine[i]);
    if (i % 3 === 2 && e < extra.length) out.push(extra[e++]);
  }
  return out;
}
