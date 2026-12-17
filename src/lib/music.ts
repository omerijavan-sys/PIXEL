import { db } from "@/lib/db";

export type PostMusic = {
  title: string;
  artist: string;
  art?: string | null;
  url?: string | null;
  ytId?: string | null;
};

const BASE = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

/** Search Primegram X's music: its own uploaded tracks plus its Spotify search function. */
export async function searchPrimegramMusic(q: string): Promise<PostMusic[]> {
  const term = q.trim();
  const out: PostMusic[] = [];
  let tracksQuery = db.schema("public").from("music_tracks").select("title, artist, audio_url, cover_url").limit(20);
  if (term) tracksQuery = tracksQuery.or(`title.ilike.%${term}%,artist.ilike.%${term}%`);
  const { data: own } = await tracksQuery;
  for (const t of own ?? []) out.push({ title: t.title, artist: t.artist ?? "", art: t.cover_url, url: t.audio_url });
  if (term.length >= 2) {
    try {
      const res = await fetch(`${BASE}/functions/v1/spotify-search`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
        body: JSON.stringify({ q: term, limit: 15 }),
      });
      const json = await res.json();
      for (const t of json.tracks ?? json.items ?? []) {
        out.push({ title: t.title, artist: t.artist ?? "", art: t.artwork ?? null, url: t.previewUrl ?? null });
      }
    } catch (error) {
      console.error("[music] search failed", error);
    }
  }
  return out;
}

/** Finds a YouTube video id through Primegram X's yt-find function, for songs with no direct audio. */
export async function findYoutubeId(m: PostMusic): Promise<string | null> {
  try {
    const { data } = await db.functions.invoke("yt-find", { body: { q: `${m.title} ${m.artist}`.trim() } });
    return (data as { id?: string } | null)?.id ?? null;
  } catch {
    return null;
  }
}
