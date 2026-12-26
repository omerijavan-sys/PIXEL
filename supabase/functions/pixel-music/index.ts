import { SHELVES, type Song, byArtist, interleave, mainArtist, mixList, pickArtist, toSong } from "./shelves.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200, cache = 0) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { ...cors, "Content-Type": "application/json", ...(cache ? { "Cache-Control": `public, max-age=${cache}` } : {}) },
  });

const API = "https://api.deezer.com";
const cache = new Map<string, { at: number; songs: Song[] }>();
const SHELF_TTL = 6 * 60 * 60 * 1000;
const SEARCH_TTL = 30 * 60 * 1000;

// deno-lint-ignore no-explicit-any
async function deezer(path: string): Promise<any[]> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${API}${path}`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`Deezer ${r.status}`);
    const d = await r.json();
    if (d?.error) throw new Error(`Deezer ${d.error.code ?? ""} ${d.error.message ?? ""}`.trim());
    return Array.isArray(d?.data) ? d.data : [];
  } finally {
    clearTimeout(t);
  }
}

async function artistSongs(name: string, take = 3): Promise<Song[]> {
  try {
    const id = pickArtist(await deezer(`/search/artist?q=${encodeURIComponent(name)}&limit=5`), name);
    if (!id) return [];
    return byArtist(await deezer(`/artist/${id}/top?limit=8`), name, take);
  } catch {
    return [];
  }
}

/**
 * Songs like this one (a Track mix): Deezer's radio for the song's artist, which mixes them with similar
 * artists. Songs from Deezer come with their id; others (YouTube, Audius) are found by artist name.
 */
async function mix(id: string | null, artist: string): Promise<Song[]> {
  let artistId: number | null = null;
  let seed: Song | null = null;
  if (id) {
    const r = await fetch(`${API}/track/${id}`);
    const t = r.ok ? await r.json() : null;
    if (t && !t.error) { artistId = t.artist?.id ? Number(t.artist.id) : null; seed = toSong(t); }
  }
  const name = mainArtist(artist);
  if (!artistId && name) {
    const found = await deezer(`/search/artist?q=${encodeURIComponent(name)}&limit=5`);
    artistId = pickArtist(found, name) ?? (found[0]?.id ? Number(found[0].id) : null);
  }
  if (!artistId) {
    return name ? (await deezer(`/search?q=${encodeURIComponent(name)}&limit=40`)).map(toSong).filter((x): x is Song => !!x) : [];
  }
  const [radio, top] = await Promise.all([
    deezer(`/artist/${artistId}/radio?limit=50`).catch(() => []),
    deezer(`/artist/${artistId}/top?limit=5`).catch(() => []),
  ]);
  const songs = (list: unknown[]) => list.map(toSong).filter((x): x is Song => !!x);
  // A few of the artist's own songs spread through the radio, so the mix stays close to the seed.
  const own = songs(top), others = songs(radio);
  const blended: Song[] = [];
  for (let i = 0; i < others.length || i / 4 < own.length; i++) {
    if (i % 4 === 3 && own[Math.floor(i / 4)]) blended.push(own[Math.floor(i / 4)]);
    if (others[i]) blended.push(others[i]);
  }
  return mixList(seed, blended);
}

async function shelf(id: string): Promise<Song[]> {
  const s = SHELVES.find((x) => x.id === id);
  if (!s) throw Object.assign(new Error("Unknown shelf"), { status: 400 });
  if (s.chart) return (await deezer("/chart/0/tracks?limit=60")).map(toSong).filter((x): x is Song => !!x);
  const lists: Song[][] = [];
  // Deezer allows about 50 requests in 5 seconds, so ask a few artists at a time.
  const artists = s.artists ?? [];
  for (let i = 0; i < artists.length; i += 5) lists.push(...await Promise.all(artists.slice(i, i + 5).map((a) => artistSongs(a))));
  if (s.query) lists.push((await deezer(`/search?q=${encodeURIComponent(s.query)}&order=RANKING&limit=30`).catch(() => [])).map(toSong).filter((x): x is Song => !!x));
  return interleave(lists);
}

async function cached(key: string, ttl: number, load: () => Promise<Song[]>): Promise<Song[]> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.songs;
  try {
    const songs = await load();
    if (songs.length) cache.set(key, { at: Date.now(), songs });
    return songs;
  } catch (e) {
    if (hit) return hit.songs; // an older list beats an error
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const q = typeof body?.q === "string" ? body.q.trim().slice(0, 100) : "";
    if (q.length >= 2) {
      const songs = await cached(`q:${q.toLowerCase()}`, SEARCH_TTL, async () =>
        (await deezer(`/search?q=${encodeURIComponent(q)}&limit=40`)).map(toSong).filter((x): x is Song => !!x));
      return json({ songs }, 200, 600);
    }
    if (body?.mix && typeof body.mix === "object") {
      const dz = typeof body.mix.id === "string" && /^dz:\d{1,15}$/.test(body.mix.id) ? body.mix.id.slice(3) : null;
      const artist = typeof body.mix.artist === "string" ? body.mix.artist.trim().slice(0, 80) : "";
      if (!dz && artist.length < 2) return json({ error: "Say which song" }, 400);
      const songs = await cached(`mix:${dz ?? artist.toLowerCase()}`, SHELF_TTL, () => mix(dz, artist));
      return json({ songs }, 200, 3600);
    }
    const id = typeof body?.shelf === "string" ? body.shelf : "top";
    const songs = await cached(`shelf:${id}`, SHELF_TTL, () => shelf(id));
    return json({ songs }, 200, 3600);
  } catch (e) {
    console.error("pixel-music:", e);
    return json({ error: e instanceof Error ? e.message : "Music error" }, (e as { status?: number }).status ?? 502);
  }
});
