import type { ComponentProps } from "react";
import type { PostCard } from "@/components/PostCard";
import { db } from "@/lib/db";

export type FeedPost = ComponentProps<typeof PostCard>["post"];
type Row = Omit<FeedPost, "image_url" | "video_url" | "caption" | "profiles"> & {
  image_url: string | null; video_url: string | null; caption: string | null;
  profiles: { id: string; username: string; avatar_url: string | null } | null;
};

export const POST_SELECT =
  "id, image_url, video_url, media_type, caption, created_at, user_id, audience, feeling, location, is_pinned, edited_at, repost_of, poll_options, profiles:user_id (id, username, avatar_url), likes (user_id, reaction)";

export const normalizePosts = (data: unknown): FeedPost[] =>
  ((data ?? []) as Row[]).flatMap((post) =>
    post.profiles
      ? [{ ...post, image_url: post.image_url ?? "", video_url: post.video_url ?? undefined, caption: post.caption ?? "",
          profiles: { ...post.profiles, avatar_url: post.profiles.avatar_url ?? "" } }]
      : []);

export const queryPosts = () => db.from("posts").select(POST_SELECT);
