import { useState, useRef, useEffect } from "react";
import { appUrl } from "@/lib/app-url";
import { Heart, MessageCircle, Send, Eye, EyeOff, Volume2, VolumeX, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { CommentsSection } from "@/components/CommentsSection";
import { useVideoOutro } from "@/components/VideoOutro";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";

export interface ReelCardReel {
  id: string;
  video_url: string;
  caption: string | null;
  views: number | null;
  likes_count?: number;
  comments_count?: number;
  profiles: {
    id: string;
    username: string;
    avatar_url: string | null;
  };
}

interface ReelCardProps {
  reel: ReelCardReel;
  isActive?: boolean;
}

export const ReelCard = ({ reel, isActive }: ReelCardProps) => {
  const { user } = useAuth();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(reel.likes_count ?? 0);
  const [commentCount, setCommentCount] = useState(reel.comments_count ?? 0);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showComments, setShowComments] = useState(false);
  const [showActions, setShowActions] = useState(true);
  const { url: securedVideoUrl } = useStorageObjectUrl(reel.video_url, "reels");
  const { overlay: outroOverlay } = useVideoOutro(videoRef);

  const handleShare = async () => {
    const url = appUrl("/reels");
    try {
      if (navigator.share) {
        await navigator.share({ title: `Reel by ${reel.profiles.username}`, text: reel.caption ?? undefined, url });
        return;
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied!");
    } catch {
      toast.error("Couldn't share");
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadState = async () => {
      // Check whether current user liked this reel
      if (user) {
        const { data } = await supabase
          .from("reel_likes")
          .select("id")
          .eq("reel_id", reel.id)
          .eq("user_id", user.id)
          .maybeSingle();
        if (!cancelled) setLiked(!!data);
      }
    };
    loadState();
    return () => {
      cancelled = true;
    };
  }, [user, reel.id]);

  useEffect(() => {
    if (videoRef.current) {
      if (isActive) {
        videoRef.current.play().catch(() => {});
        setPlaying(true);
      } else {
        videoRef.current.pause();
        setPlaying(false);
      }
    }
  }, [isActive]);

  const handleVideoClick = () => {
    if (videoRef.current) {
      if (playing) {
        videoRef.current.pause();
        setPlaying(false);
      } else {
        videoRef.current.play();
        setPlaying(true);
      }
    }
  };

  const handleLike = async () => {
    if (!user) return toast.error("Sign in to like");
    const wasLiked = liked;
    setLiked(!wasLiked);
    setLikeCount((c) => c + (wasLiked ? -1 : 1));
    try {
      const { error } = wasLiked
        ? await supabase.from("reel_likes").delete().eq("reel_id", reel.id).eq("user_id", user.id)
        : await supabase.from("reel_likes").insert({ reel_id: reel.id, user_id: user.id });
      if (error) throw error;
    } catch {
      // revert
      setLiked(wasLiked);
      setLikeCount((c) => c + (wasLiked ? 1 : -1));
      toast.error("Failed to update like");
    }
  };

  const fmt = (n: number) =>
    n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`;

  return (
    <div className="relative h-screen w-full bg-black snap-start snap-always">
      <video
        ref={videoRef}
        src={securedVideoUrl ?? undefined}
        className="h-full w-full object-contain"
        loop={false}
        playsInline
        muted={muted}
        preload="metadata"
        onClick={handleVideoClick}
        onLoadedData={() => setLoading(false)}
        onWaiting={() => setLoading(true)}
        onPlaying={() => setLoading(false)}
      />
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
          <Loader2 className="h-10 w-10 animate-spin text-white/80" />
        </div>
      )}
      {outroOverlay}

      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/60 pointer-events-none" />

      <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-10">
        <div className="flex items-center gap-2">
          <Link to={`/profile/${reel.profiles.id}`}>
            <Avatar className="h-10 w-10 border-2 border-white">
              <AvatarImage src={reel.profiles.avatar_url ?? undefined} />
              <AvatarFallback className="bg-primary text-white">
                {reel.profiles.username.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </Link>
          <Link to={`/profile/${reel.profiles.id}`}>
            <span className="text-white font-semibold drop-shadow-lg">
              {reel.profiles.username}
            </span>
          </Link>
        </div>
        <button
          onClick={() => setShowActions((s) => !s)}
          aria-label={showActions ? "Hide buttons" : "Show buttons"}
          className="liquid-glass rounded-full p-2.5 text-white"
        >
          {showActions ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>

      <div className="absolute bottom-24 left-4 right-24 z-10">
        <p className="text-white text-sm mb-2 drop-shadow-lg line-clamp-3">
          {reel.caption}
        </p>
        <p className="text-white/80 text-xs drop-shadow-lg">
          {reel.views?.toLocaleString() ?? 0} views
        </p>
      </div>

      {showActions && (
        <div className="absolute bottom-28 right-3 z-10 liquid-glass rounded-full px-2 py-4 flex flex-col gap-5 animate-in fade-in slide-in-from-right-4">
          <button onClick={handleLike} className="flex flex-col items-center gap-1" aria-label="Like">
            <Heart className={`h-7 w-7 transition-transform active:scale-125 ${liked ? "fill-red-500 text-red-500" : "text-white"}`} />
            <span className="text-white text-xs font-semibold">{fmt(likeCount)}</span>
          </button>
          <button className="flex flex-col items-center gap-1" onClick={() => setShowComments(!showComments)} aria-label="Comments">
            <MessageCircle className="h-7 w-7 text-white" />
            <span className="text-white text-xs font-semibold">{fmt(commentCount)}</span>
          </button>
          <button className="flex flex-col items-center gap-1" onClick={handleShare} aria-label="Share">
            <Send className="h-7 w-7 text-white" />
          </button>
          <button onClick={() => setMuted(!muted)} className="flex flex-col items-center gap-1" aria-label="Mute">
            {muted ? <VolumeX className="h-7 w-7 text-white" /> : <Volume2 className="h-7 w-7 text-white" />}
          </button>
        </div>
      )}

      {showComments && (
        <div className="absolute bottom-20 left-0 right-0 z-20 bg-black/80 backdrop-blur-md rounded-t-2xl max-h-[50vh] overflow-y-auto">
          <CommentsSection
            targetType="reel"
            targetId={reel.id}
            isOpen={showComments}
            onClose={() => setShowComments(false)}
            onCountChange={(n) => setCommentCount(n)}
          />
        </div>
      )}
    </div>
  );
};
