import type { Track } from "@/contexts/MusicPlayerContext";

/**
 * What this person played, kept only on this device (localStorage), for Made for you: the daily mixes and the
 * time-of-day mix. Never sent anywhere; clearing the app's data clears it.
 */
const KEY = "pixel_listens";
const MAX = 400;
export type Listen = Pick<Track, "id" | "title" | "artist" | "albumArt" | "platform" | "previewUrl" | "genre" | "artistId" | "sourceUrl"> & { at: number };

export function listens(): Listen[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as Listen[]).filter((l) => l && typeof l.id === "string" && typeof l.artist === "string") : [];
  } catch {
    return [];
  }
}

/** Notes a song once it has started; the same song again within ten minutes counts once. */
export function recordListen(t: Track) {
  if (!t.id || !t.title) return;
  const all = listens();
  const last = all.find((l) => l.id === t.id);
  if (last && Date.now() - last.at < 10 * 60 * 1000) return;
  const entry: Listen = {
    id: t.id, title: t.title, artist: t.artist, albumArt: t.albumArt, platform: t.platform, previewUrl: t.previewUrl,
    genre: t.genre, artistId: t.artistId, sourceUrl: t.sourceUrl, at: Date.now(),
  };
  try { localStorage.setItem(KEY, JSON.stringify([entry, ...all].slice(0, MAX))); } catch { /* storage full or private mode */ }
}

export const listenTrack = (l: Listen): Track => ({
  id: l.id, title: l.title, artist: l.artist, albumArt: l.albumArt, platform: l.platform, previewUrl: l.previewUrl,
  genre: l.genre, artistId: l.artistId, sourceUrl: l.sourceUrl,
});

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** The artists played most in the last 30 days, each with one song of theirs to seed a mix, most played first. */
export function topArtists(all: Listen[] = listens(), now = Date.now()): { artist: string; count: number; seed: Listen }[] {
  const recent = all.filter((l) => now - l.at < 30 * 24 * 3600 * 1000);
  const by = new Map<string, { artist: string; count: number; seed: Listen }>();
  for (const l of recent) {
    const key = norm(l.artist.split(/\s+(?:ft\.?|feat\.?|&|x)\s+|,/i)[0] ?? l.artist);
    if (!key) continue;
    const hit = by.get(key);
    if (hit) hit.count++;
    else by.set(key, { artist: l.artist, count: 1, seed: l });
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

/** Songs played most often lately, for mixing back into the day's mixes. */
export function favourites(all: Listen[] = listens(), take = 30): Track[] {
  const counts = new Map<string, { n: number; l: Listen }>();
  for (const l of all) {
    const hit = counts.get(l.id);
    if (hit) hit.n++;
    else counts.set(l.id, { n: 1, l });
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, take).map((x) => listenTrack(x.l));
}

export type DayPart = "morning" | "afternoon" | "evening" | "night";
/** Morning 5 to 12, afternoon 12 to 17, evening 17 to 22, and night after that, by the phone's clock. */
export function dayPart(date = new Date()): DayPart {
  const h = date.getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 22 ? "evening" : "night";
}

/** A number for today, so the day's mixes come out in the same order until midnight. */
export const daySeed = (date = new Date()) => Number(`${date.getFullYear()}${date.getMonth() + 1}${date.getDate()}`);
