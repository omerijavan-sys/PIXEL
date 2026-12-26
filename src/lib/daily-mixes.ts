import type { Track } from "@/contexts/MusicPlayerContext";
import { audiusShelf } from "@/lib/audius";
import { hubTrack, loadHubSongs } from "@/lib/music";
import { trackMix } from "@/lib/mixes";
import { shuffled } from "@/lib/shuffle";
import { dayPart, daySeed, favourites, listenTrack, listens, topArtists, type DayPart } from "@/lib/listening";
import { greetingFor } from "@/lib/greeting";
import { tr } from "@/lib/i18n";

export type Mix = { id: string; title: string; about: string; art: string[]; tracks: Track[] };
export type MadeForYou = { now: Mix; daily: Mix[]; personal: boolean };

const CACHE = "pixel_mixes_v1";
const key = (t: Track) => `${t.title}|${t.artist}`.toLowerCase();

/** Several lists woven together one song at a time, without repeats. */
function weave(lists: Track[][], take = 50): Track[] {
  const out: Track[] = [];
  const seen = new Set<string>();
  for (let i = 0; lists.some((l) => i < l.length) && out.length < take; i++) {
    for (const l of lists) {
      const t = l[i];
      if (!t || seen.has(key(t))) continue;
      seen.add(key(t));
      out.push(t);
      if (out.length >= take) break;
    }
  }
  return out;
}

const shelf = (id: string) => loadHubSongs({ shelf: id }).then((s) => s.map(hubTrack)).catch(() => [] as Track[]);
const art = (tracks: Track[]) => [...new Set(tracks.map((t) => t.albumArt).filter(Boolean))].slice(0, 4);

/** What each part of the day leans towards, before your own favourites are mixed in. */
const MOODS: Record<DayPart, { shelves: string[]; chill?: boolean; about: () => string }> = {
  morning: { shelves: ["gospel", "africa"], about: () => tr("Bright songs to start your day, with ones you love") },
  afternoon: { shelves: ["top", "kenya"], about: () => tr("Today's hits and your favourites to keep you going") },
  evening: { shelves: ["rnb", "amapiano"], about: () => tr("R&B and Amapiano for the evening, with your favourites") },
  night: { shelves: ["rnb"], chill: true, about: () => tr("Slow and calm songs for the night") },
};

async function nowMix(part: DayPart, mine: Track[], seed: number): Promise<Mix> {
  const mood = MOODS[part];
  const lists = await Promise.all([
    ...mood.shelves.map((s) => shelf(s).then((l) => shuffled(l, seed))),
    mood.chill ? audiusShelf("chill").catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
  ]);
  const tracks = weave([shuffled(mine, seed + 1), ...lists]);
  return { id: `now-${part}`, title: greetingFor(part), about: mood.about(), art: art(tracks), tracks };
}

async function dailyMixes(seed: number): Promise<{ mixes: Mix[]; personal: boolean }> {
  const top = topArtists();
  const loved = favourites();
  if (top.length >= 2) {
    const groups = [0, 1, 2].map((g) => top.filter((_, i) => i % 3 === g).slice(0, 3)).filter((g) => g.length);
    const mixes = await Promise.all(groups.map(async (group, n) => {
      const lists = await Promise.all(group.map((a) => trackMix(listenTrack(a.seed)).then((l) => l.slice(0, 16)).catch(() => [] as Track[])));
      const own = loved.filter((t) => group.some((a) => t.artist.toLowerCase().includes(a.artist.toLowerCase().split(/\s+(?:ft\.?|feat\.?|&|x)\s+|,/i)[0])));
      const tracks = weave([own, ...lists.map((l) => shuffled(l, seed + n))]);
      return { id: `daily-${n + 1}`, title: tr("Daily Mix {n}", { n: n + 1 }), about: group.map((a) => a.artist).join(", "), art: art(tracks), tracks };
    }));
    return { mixes: mixes.filter((m) => m.tracks.length), personal: true };
  }
  // Nothing played yet: start from PIXEL's own shelves.
  const starters: [string, () => string][] = [["kenya", () => tr("Kenya's favourites")], ["africa", () => tr("Afrobeats and Bongo")], ["amapiano", () => tr("Amapiano")]];
  const mixes = await Promise.all(starters.map(async ([id, about], n) => {
    const tracks = shuffled(await shelf(id), seed + n).slice(0, 40);
    return { id: `daily-${n + 1}`, title: tr("Daily Mix {n}", { n: n + 1 }), about: about(), art: art(tracks), tracks };
  }));
  return { mixes: mixes.filter((m) => m.tracks.length), personal: false };
}

/**
 * Made for you: a mix for the time of day and up to three daily mixes, from the artists played most on this
 * phone. They stay the same all day (the time mix until the next part of the day), so they're kept here.
 */
export async function madeForYou(date = new Date(), fresh = false): Promise<MadeForYou> {
  const day = daySeed(date), part = dayPart(date);
  try {
    const hit = JSON.parse(localStorage.getItem(CACHE) ?? "null") as (MadeForYou & { day: number; part: DayPart }) | null;
    if (!fresh && hit && hit.day === day && hit.part === part && hit.now?.tracks?.length) return hit;
  } catch { /* rebuild */ }
  const mine = favourites();
  const [now, daily] = await Promise.all([nowMix(part, mine, day), dailyMixes(day)]);
  const result: MadeForYou = { now, daily: daily.mixes, personal: daily.personal };
  try { localStorage.setItem(CACHE, JSON.stringify({ ...result, day, part })); } catch { /* too big or private mode */ }
  return result;
}

export const hasListened = () => listens().length > 0;
