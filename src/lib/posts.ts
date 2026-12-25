import type { ComponentProps } from "react";
import type { PostCard } from "@/components/PostCard";
import { db } from "@/lib/db";

/** The database refuses more than these. */
export const MAX_PHOTOS = 10;
export const MAX_TAGS = 20;

export interface TaggedPerson { id: string; username: string }
export type FeedPost = ComponentProps<typeof PostCard>["post"];
type Row = Omit<FeedPost, "image_url" | "video_url" | "caption" | "profiles"> & {
  image_url: string | null; video_url: string | null; caption: string | null;
  profiles: { id: string; username: string; avatar_url: string | null } | null;
};

export const POST_SELECT =
  "id, image_url, photos, video_url, media_type, caption, created_at, user_id, audience, feeling, location, is_pinned, edited_at, repost_of, poll_options, music, backdrop, comments_from, series_id, episode, video_series (title), profiles:user_id (id, username, avatar_url), likes (user_id, reaction), post_tags (user_id, profiles:user_id (id, username))";

export const normalizePosts = (data: unknown): FeedPost[] =>
  ((data ?? []) as Row[]).flatMap((post) =>
    post.profiles
      ? [{ ...post, image_url: post.image_url ?? "", video_url: post.video_url ?? undefined, caption: post.caption ?? "",
          profiles: { ...post.profiles, avatar_url: post.profiles.avatar_url ?? "" } }]
      : []);

export const queryPosts = () => db.from("posts").select(POST_SELECT);
/** For feeds: leaves out the posts you have hidden. */
export const queryFeed = () => db.from("posts").select(`${POST_SELECT}, hidden_posts ()`).is("hidden_posts", null);
