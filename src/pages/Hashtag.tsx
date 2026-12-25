import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { PageLayout, Empty } from "@/components/PageLayout";
import { PostCard } from "@/components/PostCard";
import { normalizePosts, queryFeed, type FeedPost } from "@/lib/posts";
import { tr } from "@/lib/i18n";

export default function Hashtag() {
  const { tag = "" } = useParams();
  const clean = decodeURIComponent(tag).replace(/[^\p{L}\p{N}_]/gu, "");
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const load = () => {
    void queryFeed().ilike("caption", `%#${clean}%`).order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => setPosts(normalizePosts(data)));
  };
  useEffect(load, [clean]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PageLayout title={`#${clean}`} subtitle={posts ? (posts.length === 1 ? tr("{count} recent post", { count: posts.length }) : tr("{count} recent posts", { count: posts.length })) : tr("Loading…")}>
      {posts?.length === 0 && <Empty>{tr("No posts use #{clean} yet. Be the first!", { clean })}</Empty>}
      {posts?.map((post) => <PostCard key={post.id} post={post} onLikeChange={load} />)}
    </PageLayout>
  );
}
