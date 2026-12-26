import type { Track } from "@/contexts/MusicPlayerContext";
import { tr } from "@/lib/i18n";

/**
 * Audius (audius.co): independent artists' songs, streamed straight from Audius with its open API. Its Open
 * Music License lets music players like PIXEL stream them, also in a paid app, as long as each song names its
 * artist and links back to Audius. These play as ordinary audio, so they keep going with the app closed.
 * Tracks an artist gated or kept off the API never come back from these calls.
 */
const API = "https://api.audius.co/v1";
const APP = "PIXEL";

export const AUDIUS_SHELVES = ["trending", "afrobeats", "amapiano", "gospel", "hiphop", "chill"] as const;
export type AudiusShelf = (typeof AUDIUS_SHELVES)[number];
const SEARCHES: Record<AudiusShelf, string | null> = {
  trending: null, afrobeats: "afrobeats", amapiano: "amapiano", gospel: "gospel", hiphop: "hip hop", chill: "lofi",
};

type AudiusTrack = {
  id?: string; title?: string; duration?: number; permalink?: string; is_streamable?: boolean; is_stream_gated?: boolean;
  is_delete?: boolean; access?: { stream?: boolean }; artwork?: Record<string, string> | null; genre?: string | null;
  user?: { id?: string; name?: string; handle?: string };
};

/** The address that plays the whole song. Audius sends it on to one of its servers. */
export const audiusStream = (id: string) => `${API}/tracks/${encodeURIComponent(id)}/stream?app_name=${APP}`;

export function audiusTrack(t: AudiusTrack): Track | null {
  if (!t?.id || !t.title || t.is_delete || t.is_streamable === false || t.is_stream_gated || t.access?.stream === false) return null;
  return {
    id: `audius-${t.id}`,
    title: t.title.trim(),
    artist: (t.user?.name || t.user?.handle || "").trim(),
    albumArt: t.artwork?.["480x480"] ?? t.artwork?.["150x150"] ?? "",
    platform: "audius",
    previewUrl: audiusStream(t.id),
    sourceUrl: t.permalink ? `https://audius.co${t.permalink}` : "https://audius.co",
    genre: t.genre || undefined,
    artistId: t.user?.id || undefined,
  };
}

async function get(path: string, params: Record<string, string>): Promise<Track[]> {
  const query = new URLSearchParams({ ...params, app_name: APP });
  const res = await fetch(`${API}${path}?${query}`);
  if (!res.ok) throw new Error(tr("Audius isn't answering right now ({status})", { status: res.status }));
  const json = (await res.json()) as { data?: AudiusTrack[] };
  const seen = new Set<string>();
  return (json.data ?? []).map(audiusTrack).filter((t): t is Track => !!t && !seen.has(t.id) && !!seen.add(t.id));
}

export const audiusSearch = (q: string) => get("/tracks/search", { query: q.trim().slice(0, 100), limit: "40" });

export function audiusShelf(shelf: AudiusShelf): Promise<Track[]> {
  const q = SEARCHES[shelf];
  return q ? get("/tracks/search", { query: q, limit: "50" }) : get("/tracks/trending", { time: "week", limit: "50" });
}

/** Songs like this Audius song: more by the same artist, then what's trending in its genre this month. */
export async function audiusMix(track: Track): Promise<Track[]> {
  const [own, genre] = await Promise.all([
    track.artistId ? get(`/users/${encodeURIComponent(track.artistId)}/tracks`, { limit: "10", sort: "plays" }).catch(() => []) : Promise.resolve([]),
    track.genre ? get("/tracks/trending", { genre: track.genre, time: "month", limit: "40" }).catch(() => [])
      : get("/tracks/search", { query: track.artist, limit: "30" }).catch(() => []),
  ]);
  const out: Track[] = [track];
  const seen = new Set([track.id]);
  const add = (t: Track | undefined) => { if (t && !seen.has(t.id) && out.length < 50) { seen.add(t.id); out.push(t); } };
  // One of the artist's own songs after every three others, so the mix stays close to the seed.
  for (let g = 0, o = 0; (g < genre.length || o < own.length) && out.length < 50;) {
    for (let k = 0; k < 3 && g < genre.length; k++) add(genre[g++]);
    if (o < own.length) add(own[o++]);
  }
  return out;
}
