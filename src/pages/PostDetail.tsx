import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PageLayout, Empty } from "@/components/PageLayout";
import { PostCard } from "@/components/PostCard";
import { useAuth } from "@/contexts/AuthContext";
import { normalizePosts, queryPosts, type FeedPost } from "@/lib/posts";

/** One post on its own page, so shared links and notifications open the right thing. */
export default function PostDetail() {
  const { postId = "" } = useParams();
  const { user, loading } = useAuth();
  const [post, setPost] = useState<FeedPost | null | undefined>(undefined);

  const load = useCallback(async () => {
    const { data, error } = await queryPosts().eq("id", postId).maybeSingle();
    if (error) console.error("[post] Could not load post", error);
    setPost(data ? normalizePosts([data])[0] ?? null : null);
  }, [postId]);
  useEffect(() => {
    setPost(undefined);
    if (!loading) void load();
  }, [load, loading, user?.id]);

  return (
    <PageLayout title="Post">
      {post === undefined && <Empty>Loading…</Empty>}
      {post === null && (
        <Empty>
          This post isn't available. It may have been deleted, or shared with a smaller audience.
          {!user && <> <Link to={`/auth?next=${encodeURIComponent(`/post/${postId}`)}`} className="text-primary underline">Sign in</Link> to check.</>}
        </Empty>
      )}
      {post && <PostCard key={post.id} post={post} isGuest={!user} onLikeChange={() => void load()} />}
    </PageLayout>
  );
}
