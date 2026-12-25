import { db } from "@/lib/db";
import { deleteMyContent } from "@/lib/delete-content";
import type { Reaction } from "@/components/CommentReaction";

/** Posts in groups and on Pages. The two work the same; only who can see them differs. */
export type CommunityType = "group_post" | "page_post";
export type CommunityPostRow = {
  id: string; body: string; photos: string[] | null; created_at: string;
  reactions: Reaction[]; comments: { count: number }[];
  user_id?: string; group_id?: string; author_id?: string; page_id?: string;
};
export const MAX_COMMUNITY_PHOTOS = 10;
const TABLES = { group_post: "community_group_posts", page_post: "page_posts" } as const;
const WITH = "reactions:community_reactions(user_id, reaction), comments:community_comments(count)";

export const queryGroupPosts = () => db.from("community_group_posts").select(`id, body, photos, created_at, user_id, group_id, ${WITH}`).order("created_at", { ascending: false });
export const queryPagePosts = () => db.from("page_posts").select(`id, body, photos, created_at, author_id, page_id, ${WITH}`).order("created_at", { ascending: false });

/** Your own posts take their files with them; the database looks after those of others that you remove. */
export async function removeCommunityPost(type: CommunityType, id: string, own: boolean) {
  if (own) return deleteMyContent(type, id);
  const { error } = await db.from(TABLES[type]).delete().eq("id", id);
  if (error) throw error;
}
