import { db } from "@/lib/db";
import type { FeedPost } from "@/lib/posts";

export const SERIES_TITLE_MAX = 80;
export const SERIES_ABOUT_MAX = 500;
export interface Series { id: string; user_id: string; title: string; about: string; created_at: string }
/** A video post or a reel. A post has no kind, so any post with a video can be shown as one. */
export type ViewerVideo = Pick<FeedPost, "id" | "video_url" | "caption" | "created_at" | "profiles" | "series_id" | "episode" | "video_series"> & { kind?: "post" | "reel" };

type Row = { id: string; video_url: string | null; caption: string | null; created_at: string; series_id?: string | null; episode?: number | null; profiles: { id: string; username: string; avatar_url: string | null } | null };
const COLUMNS = "id, video_url, caption, created_at, series_id, episode, profiles:user_id (id, username, avatar_url)";
const videos = (rows: unknown, kind: "post" | "reel"): ViewerVideo[] => ((rows ?? []) as Row[]).flatMap((row) => row.video_url && row.profiles
  ? [{ ...row, kind, video_url: row.video_url, caption: row.caption ?? "", profiles: { ...row.profiles, avatar_url: row.profiles.avatar_url ?? "" } }] : []);
/** Posts and reels share one row of numbers. */
export const inOrder = (posts: unknown, reels: unknown) => [...videos(posts, "post"), ...videos(reels, "reel")].sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));

export async function loadSeries(id: string) {
  const [series, posts, reels] = await Promise.all([
    db.from("video_series").select("id, user_id, title, about, created_at, profiles:user_id (id, username, avatar_url)").eq("id", id).maybeSingle(),
    db.from("posts").select(COLUMNS).eq("series_id", id).order("episode").limit(500),
    db.from("reels").select(COLUMNS).eq("series_id", id).order("episode").limit(500),
  ]);
  const error = series.error ?? posts.error ?? reels.error;
  if (error) throw error;
  return series.data && { ...(series.data as unknown as Series & { profiles: Row["profiles"] }), episodes: inOrder(posts.data, reels.data) };
}

export type SeriesInList = Series & { count: number };
export async function seriesOf(userId: string): Promise<SeriesInList[]> {
  const { data, error } = await db.from("video_series").select("id, user_id, title, about, created_at, posts (count), reels (count)").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return ((data ?? []) as unknown as (Series & { posts: { count: number }[]; reels: { count: number }[] })[])
    .map(({ posts, reels, ...series }) => ({ ...series, count: (posts?.[0]?.count ?? 0) + (reels?.[0]?.count ?? 0) }));
}

/** Your videos that aren't in any series yet, newest first. */
export async function looseVideos(userId: string) {
  const [posts, reels] = await Promise.all((["posts", "reels"] as const).map((table) =>
    db.from(table).select(COLUMNS).eq("user_id", userId).is("series_id", null).not("video_url", "is", null).order("created_at", { ascending: false }).limit(60)));
  if (posts.error ?? reels.error) throw posts.error ?? reels.error;
  return [...videos(posts.data, "post"), ...videos(reels.data, "reel")].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function createSeries(userId: string, title: string, about = ""): Promise<string> {
  const { data, error } = await db.from("video_series").insert({ user_id: userId, title: title.trim(), about: about.trim() }).select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}
/** Puts one of your videos in a series, as its next episode, or takes it out with null. */
export async function placeVideo(video: ViewerVideo, series: string | null) {
  const { data, error } = await db.from(video.kind === "reel" ? "reels" : "posts").update({ series_id: series }).eq("id", video.id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("This is no longer available");
}

/** What was picked while posting: a series there already is, or the name of a new one. */
export type SeriesPick = { id: string } | { title: string } | null;
export const pickIsReady = (pick: SeriesPick) => !pick || "id" in pick || !!pick.title.trim();
export const seriesFor = async (userId: string, pick: SeriesPick) => (!pick ? null : "id" in pick ? pick.id : createSeries(userId, pick.title));
