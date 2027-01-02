import { IS_PLAY } from "@/lib/play";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

export type PostMusic = {
  title: string;
  artist: string;
  art?: string | null;
  url?: string | null;
  ytId?: string | null;
  /** Spotify track id, when the song came from Spotify. */
  spotifyId?: string | null;
  duration?: number | null;
  /** Trim: where in the song playback starts, and how many seconds play before it loops. */
  start?: number;
  len?: number;
  source?: "spotify" | "primegram";
};

const BASE = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

type SpotifyTrack = { id: string; title: string; artist?: string; artwork?: string | null; previewUrl?: string | null; duration?: number | null };

/**
 * Spotify tracks through Primegram X's spotify-search function. An empty search returns this year's
 * popular tracks. Spotify no longer serves previews, so playback goes through yt-find.
 */
export async function searchSpotify(q: string, limit = 20): Promise<PostMusic[]> {
  if (IS_PLAY) return [];
  const res = await fetch(`${BASE}/functions/v1/spotify-search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ q: q.trim(), limit }),
  });
  if (!res.ok) throw new Error(tr("Spotify search failed ({status})", { status: res.status }));
  const json = (await res.json()) as { tracks?: SpotifyTrack[]; items?: SpotifyTrack[] };
  return (json.tracks ?? json.items ?? []).map((t) => ({
    title: t.title, artist: t.artist ?? "", art: t.artwork ?? null, url: t.previewUrl ?? null,
    spotifyId: t.id, duration: t.duration ?? null, source: "spotify" as const,
  }));
}

/** Songs uploaded to Primegram X itself. */
export async function searchPrimegramUploads(q: string): Promise<PostMusic[]> {
  const term = q.trim().replace(/[%,()]/g, " ");
  let query = db.schema("public").from("music_tracks").select("title, artist, audio_url, cover_url").limit(20);
  if (term) query = query.or(`title.ilike.%${term}%,artist.ilike.%${term}%`);
  const { data } = await query;
  return (data ?? []).map((t) => ({ title: t.title, artist: t.artist ?? "", art: t.cover_url, url: t.audio_url, source: "primegram" as const }));
}

/** Spotify first, then Primegram uploads. */
export async function searchPrimegramMusic(q: string): Promise<PostMusic[]> {
  const [spotify, own] = await Promise.all([
    searchSpotify(q).catch((error) => { console.error("[music] Spotify search failed", error); return [] as PostMusic[]; }),
    searchPrimegramUploads(q).catch(() => [] as PostMusic[]),
  ]);
  return [...spotify, ...own];
}

export const spotifyTrackUrl = (id: string) => `https://open.spotify.com/track/${encodeURIComponent(id)}`;

export const formatDuration = (s?: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "");

/** Finds a YouTube video id through Primegram X's yt-find function, for songs with no direct audio. */
export async function findYoutubeId(m: PostMusic): Promise<string | null> {
  try {
    const { data } = await db.functions.invoke("yt-find", { body: { q: `${m.title} ${m.artist}`.trim() } });
    return (data as { id?: string } | null)?.id ?? null;
  } catch {
    return null;
  }
}

/** A song from PIXEL's pixel-music function (Deezer's public catalogue: title, artist and cover art). */
export type HubSong = { id: string; title: string; artist: string; art: string | null; duration: number | null };

/** Music Hub's shelves, in the order the chips show them. Ids match the pixel-music function. */
export const MUSIC_SHELVES = ["popular", "kenya", "africa", "amapiano", "gospel", "hiphop", "rnb", "pop"] as const;
export type MusicShelf = (typeof MUSIC_SHELVES)[number];

/**
 * A shelf of songs, or search results when `q` is given. Full songs still play through YouTube's
 * official player (the same lookup Spotify songs use), so Deezer only supplies the list.
 */
export async function loadHubSongs(body: { shelf?: string; q?: string; mix?: { id?: string; artist: string } }): Promise<HubSong[]> {
  if (IS_PLAY) return [];
  const res = await fetch(`${BASE}/functions/v1/pixel-music`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(tr("Music search failed ({status})", { status: res.status }));
  const json = (await res.json()) as { songs?: HubSong[] };
  return json.songs ?? [];
}

/** A Music Hub song as a player track. Full songs are found on YouTube when played. */
export const hubTrack = (m: HubSong): import("@/contexts/MusicPlayerContext").Track => ({
  id: m.id, title: m.title, artist: m.artist, albumArt: m.art ?? "", platform: "deezer", previewUrl: "",
});
