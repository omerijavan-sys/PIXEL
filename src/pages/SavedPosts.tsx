import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { PostCard } from "@/components/PostCard";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

type SavedPost = {
  id: string;
  image_url: string | null;
  video_url: string | null;
  media_type: string;
  caption: string | null;
  created_at: string;
  user_id: string;
  audience: string;
  profiles: { id: string; username: string; avatar_url: string | null };
  likes: { user_id: string; reaction: string }[];
};

const SavedPosts = () => {
  const { user, loading: authLoading } = useAuth();
  const [posts, setPosts] = useState<SavedPost[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!user) {
      setLoading(false);
      return;
    }

    const fetchSaved = async () => {
      try {
        const { data: savedRows, error: savedError } = await supabase
          .from("saved_posts")
          .select("post_id, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });
        if (savedError) throw savedError;
        const postIds = (savedRows ?? []).map((row) => row.post_id);
        if (!postIds.length) {
          if (active) setPosts([]);
          return;
        }
        const { data, error: postsError } = await supabase
          .from("posts")
          .select("id, image_url, video_url, media_type, caption, created_at, user_id, audience, profiles:user_id(id, username, avatar_url), likes(user_id, reaction)")
          .in("id", postIds);
        if (postsError) throw postsError;
        const postById = new Map((data ?? []).map((post) => [post.id, post as SavedPost]));
        if (active) setPosts(postIds.flatMap((id) => {
          const post = postById.get(id);
          return post ? [post] : [];
        }));
      } catch (error) {
        console.error("[saved-posts] Could not load saved posts", error);
        if (active) toast.error("Could not load saved posts.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchSaved();
    return () => { active = false; };
  }, [user]);

  if (authLoading || loading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-2xl px-4 py-6">
        <h1 className="mb-1 flex items-center gap-2 text-2xl font-bold"><Bookmark className="h-6 w-6" /> Saved posts</h1>
        <p className="mb-6 text-sm text-muted-foreground">Only you can see your saved posts.</p>
        {!user ? (
          <div className="py-12 text-center">
            <p className="mb-4 text-muted-foreground">Sign in to view your saved posts.</p>
            <Button asChild><Link to="/auth">Sign in</Link></Button>
          </div>
        ) : posts.length ? (
          <div className="space-y-6">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={{
                  ...post,
                  image_url: post.image_url ?? "",
                  video_url: post.video_url ?? undefined,
                  caption: post.caption ?? "",
                }}
              />
            ))}
          </div>
        ) : (
          <div className="py-12 text-center text-muted-foreground">You haven’t saved any posts yet.</div>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default SavedPosts;
