import { db } from "@/lib/db";
import type { LiveRecording } from "@/lib/live-recorder";
import { mediaStorage } from "@/lib/media-storage";

export type LiveReplay = {
  id: string; stream_id: string; host_id: string; title: string; seconds: number; started_at: string; created_at: string;
  parts: { url: string; seconds: number }[];
  host: { id: string; username: string | null; full_name: string | null; avatar_url: string | null } | null;
};
export type ReplayLine = { id: string; user_id: string; content: string; created_at: string; name: string | null };

async function people(ids: string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map<string, NonNullable<LiveReplay["host"]>>();
  const { data, error } = await db.from("profiles").select("id, username, full_name, avatar_url").in("id", wanted);
  if (error) throw error;
  return new Map((data as NonNullable<LiveReplay["host"]>[]).map((person) => [person.id, person]));
}

/** Newest first, from you and the people you follow; or only the one with this id. */
export async function loadReplays(id?: string): Promise<LiveReplay[]> {
  const query = db.from("live_replays").select("*").order("created_at", { ascending: false }).limit(30);
  const { data, error } = await (id ? query.eq("id", id) : query);
  if (error) throw error;
  const hosts = await people((data as LiveReplay[]).map((replay) => replay.host_id));
  return (data as LiveReplay[]).map((replay) => ({ ...replay, host: hosts.get(replay.host_id) ?? null }));
}

export async function loadReplayChat(streamId: string): Promise<ReplayLine[]> {
  const { data, error } = await db.from("live_stream_messages").select("id, user_id, content, created_at").eq("stream_id", streamId).order("created_at").limit(1000);
  if (error) throw error;
  const names = await people((data as ReplayLine[]).map((line) => line.user_id));
  return (data as ReplayLine[]).map((line) => ({ ...line, name: names.get(line.user_id)?.username ?? null }));
}

/** Uploads what isn't up yet, then shares the replay. `links` keeps what has been uploaded, so trying again carries on. */
export async function shareReplay(userId: string, recording: LiveRecording, links: string[], onPart: (number: number) => void) {
  for (let i = links.length; i < recording.parts.length; i++) {
    onPart(i + 1);
    const { blob, ext } = recording.parts[i];
    const path = `${userId}/live/${crypto.randomUUID()}.${ext}`;
    const { error } = await mediaStorage.from("posts").upload(path, blob);
    if (error) throw error;
    links.push(mediaStorage.from("posts").getPublicUrl(path).data.publicUrl);
  }
  const { data, error } = await db.rpc("save_live_replay", { _stream: recording.streamId, _parts: recording.parts.map((part, i) => ({ url: links[i], seconds: part.seconds })) });
  if (error) throw error;
  return data as string;
}

/** 75 becomes "1:15", and 3675 "1:01:15". */
export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds)), two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(whole / 3600), minutes = Math.floor((whole % 3600) / 60);
  return hours ? `${hours}:${two(minutes)}:${two(whole % 60)}` : `${minutes}:${two(whole % 60)}`;
}

/** The chat up to this moment of the replay; what was said before the film started shows from the beginning. */
export const chatSoFar = <T extends { created_at: string }>(lines: T[], startedAt: string, seconds: number) => {
  const until = new Date(startedAt).getTime() + seconds * 1000;
  return lines.filter((line) => new Date(line.created_at).getTime() <= until);
};
