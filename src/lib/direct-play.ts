import type { Track } from "@/contexts/MusicPlayerContext";

/**
 * Songs PIXEL may stream itself. They play as ordinary audio (on Android in PIXEL's own media service), so
 * they keep going with the app closed. YouTube's terms allow neither, so the others play only with it open.
 */
export const playsDirect = (t: Pick<Track, "platform"> | null | undefined) => t?.platform === "audius" || t?.platform === "pixel";

/** The songs around this one that can play in a row with the app closed, and where this one is among them. */
export function directRun(queue: Track[], track: Track): { songs: Track[]; index: number } {
  const at = queue.findIndex((t) => t.id === track.id);
  if (at < 0) return { songs: [track], index: 0 };
  let start = at, end = at;
  while (start > 0 && at - start < 50 && playsDirect(queue[start - 1])) start--;
  while (end < queue.length - 1 && end - at < 100 && playsDirect(queue[end + 1])) end++;
  return { songs: queue.slice(start, end + 1), index: at - start };
}

