import { supabase } from "@/integrations/supabase/client";
import type { Track } from "@/contexts/MusicPlayerContext";

export type Playlist = { id: string; name: string; description: string | null };

/** The playlist that the playing bar's heart button saves songs to. The name is stored in English. */
export const SAVED_SONGS = "Saved songs";

export async function myPlaylists(userId: string): Promise<Playlist[]> {
  const { data } = await supabase.from("playlists").select("id, name, description").eq("user_id", userId).order("created_at", { ascending: false });
  return (data as Playlist[]) ?? [];
}

export async function createPlaylist(userId: string, name: string): Promise<Playlist | null> {
  const { data, error } = await supabase.from("playlists").insert({ user_id: userId, name: name.trim() }).select("id, name, description").single();
  return error ? null : (data as Playlist);
}

/** Adds the song unless it's already there. Returns "added", "already" or "failed". */
export async function addToPlaylist(playlistId: string, track: Track): Promise<"added" | "already" | "failed"> {
  const { data: rows } = await supabase.from("playlist_songs").select("track_id").eq("playlist_id", playlistId);
  const songs = (rows as { track_id: string }[]) ?? [];
  if (songs.some((s) => s.track_id === track.id)) return "already";
  const { error } = await supabase.from("playlist_songs").insert({
    playlist_id: playlistId, track_id: track.id, title: track.title, artist: track.artist,
    album_art: track.albumArt, preview_url: track.previewUrl, platform: track.platform, position: songs.length,
  });
  return error ? "failed" : "added";
}

/** Finds the person's "Saved songs" playlist, making it the first time. */
export async function savedSongsPlaylist(userId: string): Promise<Playlist | null> {
  const { data } = await supabase.from("playlists").select("id, name, description").eq("user_id", userId).eq("name", SAVED_SONGS).limit(1);
  const found = (data as Playlist[] | null)?.[0];
  return found ?? createPlaylist(userId, SAVED_SONGS);
}

export async function isSaved(userId: string, trackId: string): Promise<boolean> {
  const list = await savedSongsPlaylist(userId);
  if (!list) return false;
  const { data } = await supabase.from("playlist_songs").select("id").eq("playlist_id", list.id).eq("track_id", trackId).limit(1);
  return !!data?.length;
}

export async function unsave(userId: string, trackId: string): Promise<boolean> {
  const list = await savedSongsPlaylist(userId);
  if (!list) return false;
  const { error } = await supabase.from("playlist_songs").delete().eq("playlist_id", list.id).eq("track_id", trackId);
  return !error;
}
