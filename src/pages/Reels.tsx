import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ReelCard, type ReelCardReel } from "@/components/ReelCard";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2, ArrowLeft, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomNav } from "@/components/BottomNav";

const Reels = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [reels, setReels] = useState<ReelCardReel[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (user) fetchReels();
  }, [user]);

  const fetchReels = async () => {
    try {
      const { data, error } = await supabase
        .from("reels")
        .select(
          "id, video_url, caption, views, thumbnail_url, created_at, user_id, profiles:user_id (id, username, avatar_url), reel_likes(count), reel_comments(count)"
        )
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      setReels(
        (data ?? []).map(({ reel_likes, reel_comments, ...reel }) => ({
          ...reel,
          likes_count: reel_likes[0]?.count ?? 0,
          comments_count: reel_comments[0]?.count ?? 0,
        }))
      );
    } catch (e) {
      console.error("Error fetching reels", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      if (!containerRef.current) return;
      const scrollTop = containerRef.current.scrollTop;
      const itemHeight = containerRef.current.clientHeight || window.innerHeight;
      const index = Math.round(scrollTop / itemHeight);
      if (index !== currentIndex && index >= 0 && index < reels.length) {
        setCurrentIndex(index);
      }
    };
    const container = containerRef.current;
    if (container) {
      container.addEventListener("scroll", handleScroll);
      return () => container.removeEventListener("scroll", handleScroll);
    }
  }, [currentIndex, reels.length]);

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-white" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="fixed inset-0 bg-black">
      <div className="absolute inset-x-0 top-0 z-50 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-3">
        <Button variant="ghost" size="icon" className="text-white hover:bg-white/20" onClick={() => navigate("/home")} aria-label="Back">
          <ArrowLeft className="h-6 w-6" />
        </Button>
        <h1 className="text-lg font-bold text-white">Reels</h1>
        <Button variant="ghost" size="icon" className="text-white hover:bg-white/20" onClick={() => navigate("/reels/dashboard")} aria-label="Create reel">
          <Plus className="h-6 w-6" />
        </Button>
      </div>

      <div
        ref={containerRef}
        className="absolute inset-x-0 top-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] snap-y snap-mandatory overflow-y-scroll scrollbar-hide lg:bottom-0"
        style={{ scrollbarWidth: "none" }}
      >
        {reels.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-white">
            <p className="text-xl font-semibold">No reels yet</p>
            <p className="text-sm text-white/60">Be the first to create one!</p>
            <Button onClick={() => navigate("/reels/dashboard")}>Create your first reel</Button>
          </div>
        ) : (
          reels.map((reel, index) => (
            <div key={reel.id} className="h-full w-full snap-start snap-always">
              <ReelCard reel={reel} isActive={index === currentIndex} />
            </div>
          ))
        )}
      </div>
      <BottomNav />
    </div>
  );
};

export default Reels;
