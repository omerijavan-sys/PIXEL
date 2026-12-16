import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { PageLayout, Empty } from "@/components/PageLayout";
import { PostCard } from "@/components/PostCard";
import { normalizePosts, queryPosts, type FeedPost } from "@/lib/posts";

export default function Hashtag() {
  const { tag = "" } = useParams();
  const clean = decodeURIComponent(tag).replace(/[^\p{L}\p{N}_]/gu, "");
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const load = () => {
    void queryPosts().ilike("caption", `%#${clean}%`).order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => setPosts(normalizePosts(data)));
  };
  useEffect(load, [clean]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PageLayout title={`#${clean}`} subtitle={posts ? `${posts.length} recent ${posts.length === 1 ? "post" : "posts"}` : "Loading…"}>
      {posts?.length === 0 && <Empty>No posts use #{clean} yet. Be the first!</Empty>}
      {posts?.map((post) => <PostCard key={post.id} post={post} onLikeChange={load} />)}
    </PageLayout>
  );
}
