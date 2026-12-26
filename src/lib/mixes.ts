import type { Track } from "@/contexts/MusicPlayerContext";
import { audiusMix } from "@/lib/audius";
import { hubTrack, loadHubSongs } from "@/lib/music";
import { songMix } from "@/lib/songs";

/**
 * Track mix: songs like this one, with the song itself first. Audius and PIXEL songs get more from their
 * own source, so the mix keeps playing with the app closed; everything else comes from Deezer's artist radio
 * (songs by the artist and by artists like them), played through YouTube as Music Hub's other songs are.
 */
export async function trackMix(track: Track): Promise<Track[]> {
  if (track.platform === "audius") return audiusMix(track);
  if (track.platform === "pixel") return songMix(track);
  const id = track.platform === "deezer" && track.id.startsWith("dz:") ? track.id : undefined;
  const songs = (await loadHubSongs({ mix: { id, artist: track.artist } })).map(hubTrack);
  const rest = songs.filter((s) => s.id !== track.id && `${s.title}|${s.artist}`.toLowerCase() !== `${track.title}|${track.artist}`.toLowerCase());
  return [track, ...rest];
}

export { shuffled, smartShuffle } from "@/lib/shuffle";
