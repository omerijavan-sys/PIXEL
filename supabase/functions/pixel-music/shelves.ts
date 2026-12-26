// Music Hub shelves. Songs come from Deezer's free public API (titles, artists and cover art);
// PIXEL plays the full song through YouTube's official embedded player, as it already does.

export type Shelf = { id: string; chart?: boolean; query?: string; artists?: string[] };

export const SHELVES: Shelf[] = [
  { id: "top", chart: true },
  { id: "kenya", artists: ["Sauti Sol", "Bien", "Nyashinski", "Otile Brown", "Nviiri the Storyteller", "Bensoul", "Khaligraph Jones", "Wakadinali", "Bahati", "Willy Paul", "Femi One", "Savara", "Mejja", "Iyanii", "Ssaru", "Charisma", "Breeder LW", "Lady Maureen"] },
  { id: "africa", artists: ["Burna Boy", "Wizkid", "Davido", "Rema", "Tems", "Ayra Starr", "Asake", "Diamond Platnumz", "Harmonize", "Zuchu", "Tyla", "Omah Lay", "Fireboy DML", "Mbosso", "Marioo", "Kizz Daniel"] },
  { id: "amapiano", query: "amapiano", artists: ["Kabza De Small", "DJ Maphorisa", "Uncle Waffles", "Tyler ICU", "Focalistic", "Young Stunna", "Kelvin Momo"] },
  { id: "gospel", artists: ["Mercy Masika", "Israel Mbonyi", "Guardian Angel", "Rose Muhando", "Maverick City Music", "Elevation Worship", "Sinach", "Moses Bliss", "Kirk Franklin", "Hillsong UNITED"] },
  { id: "hiphop", artists: ["Drake", "Kendrick Lamar", "Travis Scott", "Future", "J. Cole", "Doja Cat", "Nicki Minaj", "Lil Baby", "21 Savage", "Cardi B", "Metro Boomin", "Tyler, The Creator"] },
  { id: "rnb", artists: ["SZA", "The Weeknd", "Chris Brown", "Summer Walker", "Brent Faiyaz", "Giveon", "Daniel Caesar", "Usher", "Jhené Aiko", "Victoria Monét"] },
  { id: "pop", artists: ["Taylor Swift", "Sabrina Carpenter", "Billie Eilish", "Ariana Grande", "Dua Lipa", "Ed Sheeran", "Olivia Rodrigo", "Bruno Mars", "Lady Gaga", "Chappell Roan", "Benson Boone", "Miley Cyrus"] },
];

export type Song = { id: string; title: string; artist: string; art: string | null; duration: number | null };

// deno-lint-ignore no-explicit-any
export function toSong(t: any): Song | null {
  if (!t || t.type !== "track" || !t.id || !t.title) return null;
  if (t.readable === false) return null;
  return {
    id: `dz:${t.id}`,
    title: String(t.title_short || t.title),
    artist: String(t.artist?.name ?? ""),
    art: t.album?.cover_medium ?? t.album?.cover_big ?? null,
    duration: Number(t.duration) || null,
  };
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** The artist from Deezer's artist search whose name matches; Deezer's "artist:" track filter no longer works. */
// deno-lint-ignore no-explicit-any
export function pickArtist(items: any[], artist: string): number | null {
  const want = norm(artist);
  const hit = items.find((a) => a?.type === "artist" && norm(String(a.name ?? "")) === want);
  return hit?.id ? Number(hit.id) : null;
}

/** Keeps only songs by that artist (Deezer's artist search also returns songs that merely feature them). */
// deno-lint-ignore no-explicit-any
export function byArtist(items: any[], artist: string, take: number): Song[] {
  const want = norm(artist);
  return items.filter((t) => norm(String(t?.artist?.name ?? "")) === want).map(toSong).filter((s): s is Song => !!s).slice(0, take);
}

/** One song from each artist in turn, so a shelf doesn't play three songs by the same person in a row. */
export function interleave(lists: Song[][]): Song[] {
  const out: Song[] = [];
  const seen = new Set<string>();
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const s = l[i];
      if (!s) continue;
      const key = `${norm(s.title)}|${norm(s.artist)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

/** The main artist of a credit like "Luis Fonsi ft. Daddy Yankee" or "Rema & Selena Gomez". */
export function mainArtist(credit: string): string {
  return credit.split(/\s+(?:ft\.?|feat\.?|featuring|x|&|and|with)\s+|,\s*/i)[0]?.trim() ?? credit.trim();
}

/** A Track mix: the seed song first, then Deezer's artist radio (songs like it), without repeats. */
export function mixList(seed: Song | null, radio: Song[], take = 50): Song[] {
  const out: Song[] = [];
  const seen = new Set<string>();
  for (const s of seed ? [seed, ...radio] : radio) {
    const key = `${norm(s.title)}|${norm(s.artist)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= take) break;
  }
  return out;
}
