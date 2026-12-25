import { db } from "@/lib/db";
import { useEffect, useState, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ReelCard, type ReelCardReel } from "@/components/ReelCard";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2, ArrowLeft, Camera, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { tr } from "@/lib/i18n";

const Reels = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { reelId } = useParams();
  const [reels, setReels] = useState<ReelCardReel[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [tab, setTab] = useState<"foryou" | "following">("foryou");
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate(reelId ? `/auth?next=${encodeURIComponent(`/reels/${reelId}`)}` : "/auth");
  }, [user, authLoading, navigate, reelId]);

  useEffect(() => {
    if (user) fetchReels();
  }, [user, reelId]);

  useEffect(() => {
    if (!user) return;
    void supabase.from("follows").select("following_id").eq("follower_id", user.id).then(({ data }) => setFollowingIds(new Set((data ?? []).map((f) => f.following_id))));
  }, [user]);

  const shown = tab === "following" ? reels.filter((r) => followingIds.has(r.profiles.id)) : reels;

  useEffect(() => {
    setCurrentIndex(0);
    containerRef.current?.scrollTo({ top: 0 });
  }, [tab, reelId]);

  const fetchReels = async () => {
    try {
      const columns = "id, video_url, caption, music, views, thumbnail_url, created_at, user_id, series_id, episode, video_series (title), profiles:user_id (id, username, avatar_url), reel_likes(count), reel_comments(count)";
      const [{ data: latest, error }, linked] = await Promise.all([
        db.from("reels").select(columns).order("created_at", { ascending: false }).limit(30),
        reelId ? db.from("reels").select(columns).eq("id", reelId).maybeSingle() : null,
      ]);
      if (error) throw error;
      if (reelId && !linked?.data) toast.info(tr("That reel isn't available."));
      // A shared reel plays first, followed by the latest ones.
      const data = linked?.data ? [linked.data, ...(latest ?? []).filter((r) => r.id !== reelId)] : latest;
      setReels(
        ((data ?? []) as Array<Record<string, any> & { reel_likes: { count: number }[]; reel_comments: { count: number }[] }>).map(({ reel_likes, reel_comments, ...reel }) => ({
          ...reel,
          likes_count: reel_likes[0]?.count ?? 0,
          comments_count: reel_comments[0]?.count ?? 0,
        })) as ReelCardReel[]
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
      if (index !== currentIndex && index >= 0 && index < shown.length) {
        setCurrentIndex(index);
      }
    };
    const container = containerRef.current;
    if (container) {
      container.addEventListener("scroll", handleScroll);
      return () => container.removeEventListener("scroll", handleScroll);
    }
  }, [currentIndex, shown.length]);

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
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/20" onClick={() => navigate("/home")} aria-label={tr("Back")}>
            <ArrowLeft className="h-6 w-6" />
          </Button>
          <h1 className="text-xl font-bold text-white">{tr("Reels")}</h1>
        </div>
        <div className="flex items-center gap-1 text-sm font-semibold">
          <button onClick={() => setTab("foryou")} className={`rounded-full px-3 py-1 ${tab === "foryou" ? "bg-white/25 text-white" : "text-white/70"}`}>{tr("For you")}</button>
          <button onClick={() => setTab("following")} className={`rounded-full px-3 py-1 ${tab === "following" ? "bg-white/25 text-white" : "text-white/70"}`}>{tr("Following")}</button>
        </div>
        <div className="flex items-center">
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/20" onClick={() => navigate("/explore")} aria-label={tr("Search")}><Search className="h-5 w-5" /></Button>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/20" onClick={() => navigate("/reels/dashboard")} aria-label={tr("Create reel")}><Camera className="h-5 w-5" /></Button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="absolute inset-x-0 top-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] snap-y snap-mandatory overflow-y-scroll scrollbar-hide lg:bottom-0"
        style={{ scrollbarWidth: "none" }}
      >
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-white">
            <p className="text-xl font-semibold">{tab === "following" ? tr("No reels from people you follow") : tr("No reels yet")}</p>
            <p className="text-sm text-white/60">{tab === "following" ? tr("Follow people to see their reels here.") : tr("Be the first to create one!")}</p>
            <Button onClick={() => navigate("/reels/dashboard")}>{tr("Create your first reel")}</Button>
          </div>
        ) : (
          shown.map((reel, index) => (
            <div key={reel.id} className="h-full w-full snap-start snap-always">
              <ReelCard reel={reel} isActive={index === currentIndex} onDeleted={() => { setReels((current) => current.filter((r) => r.id !== reel.id)); setCurrentIndex((i) => Math.max(0, Math.min(i, shown.length - 2))); }} />
            </div>
          ))
        )}
      </div>
      <BottomNav />
    </div>
  );
};

export default Reels;
