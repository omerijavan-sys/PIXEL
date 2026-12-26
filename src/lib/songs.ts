import type { Track } from "@/contexts/MusicPlayerContext";
import { db } from "@/lib/db";
import { mediaStorage } from "@/lib/media-storage";
import { tr } from "@/lib/i18n";

/** A song a PIXEL artist uploaded (pixel.songs). The files sit in their own folder of PIXEL's media store. */
export type PixelSong = {
  id: string; user_id: string; title: string; artist: string; genre: string | null;
  audio_url: string; cover_url: string | null; duration: number; plays: number; created_at: string;
};

export const SONG_GENRES = ["afrobeats", "bongo", "amapiano", "gospel", "hiphop", "rnb", "pop", "reggae", "dancehall", "electronic", "benga", "other"] as const;
export const genreLabel = (g: string) => ({
  afrobeats: tr("Afrobeats"), bongo: tr("Bongo"), amapiano: tr("Amapiano"), gospel: tr("Gospel"), hiphop: tr("Hip hop"), rnb: tr("R&B"),
  pop: tr("Pop"), reggae: tr("Reggae"), dancehall: tr("Dancehall"), electronic: tr("Electronic"), benga: tr("Benga"), other: tr("Something else"),
} as Record<string, string>)[g] ?? g;

export const MAX_SONG_BYTES = 30 * 1024 * 1024;
const AUDIO_TYPES: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/flac": "flac" };
export const SONG_ACCEPT = "audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,audio/flac,.mp3,.m4a,.aac,.ogg,.wav,.flac";

/** The file's extension, or null when PIXEL can't play that kind of file. */
export function songExtension(file: File): string | null {
  if (AUDIO_TYPES[file.type]) return AUDIO_TYPES[file.type];
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return Object.values(AUDIO_TYPES).includes(ext) ? ext : null;
}

const SONG_COLUMNS = "id, user_id, title, artist, genre, audio_url, cover_url, duration, plays, created_at";

export const songTrack = (s: PixelSong): Track => ({
  id: `pixel-${s.id}`, title: s.title, artist: s.artist, albumArt: s.cover_url ?? "", platform: "pixel", previewUrl: s.audio_url,
  genre: s.genre ?? undefined, artistId: s.user_id,
});

/** Songs like this PIXEL upload: the same artist's other songs and others in its genre, most played first. */
export async function songMix(track: Track): Promise<Track[]> {
  const filters = [track.artistId ? `user_id.eq.${track.artistId}` : "", track.genre ? `genre.eq.${track.genre}` : ""].filter(Boolean);
  if (!filters.length) return [track];
  const { data } = await db.from("songs").select(SONG_COLUMNS).or(filters.join(",")).order("plays", { ascending: false }).limit(50);
  const rest = ((data as PixelSong[]) ?? []).map(songTrack).filter((t) => t.id !== track.id);
  return [track, ...rest];
}
/** The pixel.songs id inside a PIXEL song's track id. */
export const songIdOf = (track: Track) => (track.platform === "pixel" && track.id.startsWith("pixel-") ? track.id.slice(6) : null);

export async function newestSongs(): Promise<PixelSong[]> {
  const { data, error } = await db.from("songs").select(SONG_COLUMNS).order("created_at", { ascending: false }).limit(60);
  if (error) throw error;
  return (data as PixelSong[]) ?? [];
}

export async function mySongs(userId: string): Promise<PixelSong[]> {
  const { data, error } = await db.from("songs").select(SONG_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false });
  if (error) throw error;
  return (data as PixelSong[]) ?? [];
}

export async function findSongs(q: string): Promise<PixelSong[]> {
  const term = q.trim().replace(/[%,()*]/g, " ").slice(0, 80);
  const { data, error } = await db.from("songs").select(SONG_COLUMNS).or(`title.ilike.%${term}%,artist.ilike.%${term}%`).order("plays", { ascending: false }).limit(40);
  if (error) throw error;
  return (data as PixelSong[]) ?? [];
}

/** How long the song is, in whole seconds, read from the file itself. */
export function songLength(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (fn: () => void) => { URL.revokeObjectURL(url); fn(); };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(() => (Number.isFinite(audio.duration) && audio.duration > 0 ? resolve(Math.round(audio.duration)) : reject(new Error(tr("This file can't be played. Try an MP3.")))));
    audio.onerror = () => done(() => reject(new Error(tr("This file can't be played. Try an MP3."))));
    audio.src = url;
  });
}

export async function uploadSong(userId: string, song: { file: File; cover: Blob | null; title: string; artist: string; genre: string | null }): Promise<PixelSong> {
  const ext = songExtension(song.file);
  if (!ext) throw new Error(tr("Choose an MP3, M4A, AAC, OGG, WAV or FLAC file."));
  if (song.file.size > MAX_SONG_BYTES) throw new Error(tr("Songs can be up to 30 MB."));
  const duration = await songLength(song.file);
  if (duration > 1200) throw new Error(tr("Songs can be up to 20 minutes long."));
  const store = mediaStorage.from("posts");
  const audioPath = `${userId}/songs/${crypto.randomUUID()}.${ext}`;
  const up = await store.upload(audioPath, song.file, { contentType: song.file.type || `audio/${ext === "mp3" ? "mpeg" : ext}` });
  if (up.error) throw up.error;
  let coverPath: string | null = null;
  if (song.cover) {
    const coverExt = song.cover.type === "image/png" ? "png" : song.cover.type === "image/webp" ? "webp" : "jpg";
    coverPath = `${userId}/songs/${crypto.randomUUID()}.${coverExt}`;
    const c = await store.upload(coverPath, song.cover, { contentType: song.cover.type || "image/jpeg" });
    if (c.error) { await store.remove([audioPath]); throw c.error; }
  }
  const { data, error } = await db.from("songs").insert({
    user_id: userId, title: song.title.trim(), artist: song.artist.trim(), genre: song.genre,
    audio_url: store.getPublicUrl(audioPath).data.publicUrl, cover_url: coverPath ? store.getPublicUrl(coverPath).data.publicUrl : null,
    duration, rights_confirmed: true,
  }).select(SONG_COLUMNS).single();
  if (error) {
    await store.remove(coverPath ? [audioPath, coverPath] : [audioPath]);
    throw error;
  }
  return data as PixelSong;
}

/** The path inside the posts bucket, for a file in the person's own folder. */
const pathOf = (url: string) => decodeURIComponent(url.split("/m/posts/")[1] ?? "");

export async function deleteSong(song: PixelSong) {
  const { error } = await db.from("songs").delete().eq("id", song.id);
  if (error) throw error;
  const paths = [song.audio_url, song.cover_url].filter((u): u is string => !!u).map(pathOf).filter(Boolean);
  await mediaStorage.from("posts").remove(paths); // the row is gone either way; a left-over file has an unguessable name
}

export function countSongPlay(track: Track) {
  const id = songIdOf(track);
  if (id) void db.rpc("count_song_play", { _song: id });
}
