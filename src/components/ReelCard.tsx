import { db, errMessage } from "@/lib/db";
import { deleteMyContent } from "@/lib/delete-content";
import { BLANK_POSTER } from "@/lib/video-poster";
import { useState, useRef, useEffect } from "react";
import { shareUrl } from "@/lib/app-url";
import { ThumbsUp, MessageCircle, Share2, Flag, Volume2, VolumeX, Loader2, Music2, Trash2 } from "lucide-react";
import { PixelBadge } from "@/components/PixelBadge";
import { StyledName } from "@/components/StyledName";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { ReportButton } from "@/components/ReportDialog";
import { CommentsSection } from "@/components/CommentsSection";
import { useVideoOutro } from "@/components/VideoOutro";
import { MusicPlayback } from "@/components/MusicPlayback";
import type { PostMusic } from "@/lib/music";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { IS_LITE, useAutoLoad } from "@/lib/lite";
import { TapToLoad } from "@/components/TapToLoad";
import { DubControls } from "@/components/DubControls";
import { SeriesChip } from "@/components/SeriesPicker";
import { tr } from "@/lib/i18n";

export interface ReelCardReel {
  id: string;
  video_url: string;
  caption: string | null;
  music?: PostMusic | null;
  views: number | null;
  likes_count?: number;
  comments_count?: number;
  series_id?: string | null;
  episode?: number | null;
  video_series?: { title: string } | null;
  profiles: {
    id: string;
    username: string;
    avatar_url: string | null;
  };
}

interface ReelCardProps {
  reel: ReelCardReel;
  isActive?: boolean;
  onDeleted?: () => void;
}

export const ReelCard = ({ reel, isActive, onDeleted }: ReelCardProps) => {
  const { user } = useAuth();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(reel.likes_count ?? 0);
  const [commentCount, setCommentCount] = useState(reel.comments_count ?? 0);
  const [muted, setMuted] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showComments, setShowComments] = useState(false);
  const [burst, setBurst] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [following, setFollowing] = useState(false);
  const lastTap = useRef(0);
  // Lite: only the reel on screen gets a video, and only after a tap unless Data saver allows autoplay.
  // Reels scrolled past let go of theirs, which keeps memory low on small phones.
  const autoVideos = useAutoLoad("videos");
  const [tapped, setTapped] = useState(false);
  const liteHold = IS_LITE && !autoVideos && !tapped;
  const { url: securedVideoUrl } = useStorageObjectUrl(reel.video_url, "reels", !IS_LITE || (Boolean(isActive) && !liteHold));
  const { overlay: outroOverlay } = useVideoOutro(videoRef);

  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    if (!window.confirm(tr("Delete this reel? This can't be undone."))) return;
    setDeleting(true);
    try {
      await deleteMyContent("reel", reel.id);
      toast.success(tr("Reel deleted"));
      onDeleted?.();
    } catch (error) {
      toast.error(errMessage(error, tr("Couldn't delete the reel. Try again.")));
      setDeleting(false);
    }
  };

  const handleShare = async () => {
    const url = shareUrl(`/reels/${reel.id}`);
    try {
      if (navigator.share) {
        await navigator.share({ title: tr("Reel by {username}", { username: reel.profiles.username }), text: reel.caption ?? undefined, url });
        return;
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(tr("Link copied!"));
    } catch {
      toast.error(tr("Couldn't share"));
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
        if (user.id !== reel.profiles.id) {
          const { data: f } = await supabase.from("follows").select("follower_id").eq("follower_id", user.id).eq("following_id", reel.profiles.id).maybeSingle();
          if (!cancelled) setFollowing(!!f);
        }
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
  }, [isActive, securedVideoUrl]);

  // Count a view once the reel has been on screen for a moment, not while scrolling past.
  const [views, setViews] = useState(reel.views ?? 0);
  useEffect(() => {
    if (!user || !isActive || liteHold) return; // a reel still waiting for its tap hasn't been watched
    const timer = setTimeout(() => {
      void db.rpc("record_reel_view", { _reel_id: reel.id }).then(({ data, error }) => {
        if (error) console.error("[reels] Could not record view", error);
        else if (typeof data === "number") setViews(data);
      });
    }, 2000);
    return () => clearTimeout(timer);
  }, [user, isActive, reel.id, liteHold]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (playing) { v.pause(); setPlaying(false); } else { void v.play(); setPlaying(true); }
  };

  const handleVideoClick = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      if (!liked) void handleLike();
      setBurst(true);
      setTimeout(() => setBurst(false), 700);
      return;
    }
    lastTap.current = now;
    setTimeout(() => { if (lastTap.current === now) { lastTap.current = 0; togglePlay(); } }, 300);
  };

  const handleLike = async () => {
    if (!user) return toast.error(tr("Sign in to like"));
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
      toast.error(tr("Failed to update like"));
    }
  };

  const toggleFollow = async () => {
    if (!user) return toast.error(tr("Sign in to follow"));
    const was = following;
    setFollowing(!was);
    const { error } = was
      ? await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", reel.profiles.id)
      : await supabase.from("follows").insert({ follower_id: user.id, following_id: reel.profiles.id });
    if (error) { setFollowing(was); toast.error(tr("Couldn't update follow")); }
  };

  const fmt = (n: number) =>
    n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`;

  return (
    <div className="relative h-full w-full snap-start snap-always overflow-hidden bg-black">
      <video
        poster={BLANK_POSTER}
        ref={videoRef}
        src={securedVideoUrl ?? undefined}
        className="absolute inset-0 h-full w-full object-cover"
        loop
        playsInline
        muted={muted}
        preload="metadata"
        onClick={handleVideoClick}
        onLoadedData={() => setLoading(false)}
        onWaiting={() => setLoading(true)}
        onPlaying={() => setLoading(false)}
        onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgress(v.currentTime / v.duration); }}
      />
      {liteHold && <TapToLoad kind="video" onLoad={() => setTapped(true)} className="z-[5] bg-black" />}
      {loading && !liteHold && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin text-white/80" />
        </div>
      )}
      {burst && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <ThumbsUp className="h-24 w-24 animate-ping fill-white text-white" />
        </div>
      )}
      {outroOverlay}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />

      <button
        onClick={() => setMuted(!muted)}
        aria-label={muted ? tr("Unmute") : tr("Mute")}
        className="absolute end-3 top-16 z-10 rounded-full bg-black/40 p-2 text-white"
      >
        {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>

      {!liteHold && <DubControls videoRef={videoRef} kind="reel" id={reel.id} series={reel.series_id} active={!!isActive} muted={muted} onSound={() => setMuted(false)}
        buttonClass="absolute end-3 top-28 z-10 !bg-black/40" wordsClass="absolute inset-x-0 bottom-52 z-20" />}

      <div className="absolute bottom-5 end-3 z-10 flex flex-col items-center gap-6">
        <button onClick={handleLike} className="flex flex-col items-center gap-1" aria-label={tr("Like")}>
          <ThumbsUp className={`h-7 w-7 drop-shadow transition-transform active:scale-125 ${liked ? "fill-[#1877F2] text-[#1877F2]" : "text-white"}`} />
          <span className="text-xs font-semibold text-white drop-shadow">{fmt(likeCount)}</span>
        </button>
        <button className="flex flex-col items-center gap-1" onClick={() => setShowComments(!showComments)} aria-label={tr("Comments")}>
          <MessageCircle className="h-7 w-7 text-white drop-shadow" />
          <span className="text-xs font-semibold text-white drop-shadow">{fmt(commentCount)}</span>
        </button>
        <button className="flex flex-col items-center gap-1" onClick={handleShare} aria-label={tr("Share")}>
          <Share2 className="h-7 w-7 text-white drop-shadow" />
          <span className="text-xs font-semibold text-white drop-shadow">{tr("Share")}</span>
        </button>
        <ReportButton type="reel" id={reel.id} ownerId={reel.profiles.id} className="flex flex-col items-center gap-1">
          <Flag className="h-6 w-6 text-white drop-shadow" />
          <span className="text-xs font-semibold text-white drop-shadow">{tr("Report")}</span>
        </ReportButton>
        {user?.id === reel.profiles.id && (
          <button className="flex flex-col items-center gap-1" disabled={deleting} onClick={() => void remove()} aria-label={tr("Delete reel")}>
            {deleting ? <Loader2 className="h-6 w-6 animate-spin text-white" /> : <Trash2 className="h-6 w-6 text-white drop-shadow" />}
            <span className="text-xs font-semibold text-white drop-shadow">{tr("Delete")}</span>
          </button>
        )}
      </div>

      <div className="absolute bottom-5 end-20 start-4 z-10 text-white">
        {reel.series_id && <div className="mb-2"><SeriesChip video={reel} className="bg-white/20 text-white backdrop-blur" /></div>}
        <div className="mb-2 flex items-center gap-2">
          <Link to={`/profile/${reel.profiles.id}`}>
            <Avatar className="h-10 w-10 border border-white/70">
              <AvatarImage src={reel.profiles.avatar_url ?? undefined} />
              <AvatarFallback className="bg-primary text-white">{reel.profiles.username.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
          </Link>
          <Link to={`/profile/${reel.profiles.id}`} className="flex items-center gap-1 text-[15px] font-semibold drop-shadow">
            <StyledName userId={reel.profiles.id} name={reel.profiles.username} />
            <PixelBadge userId={reel.profiles.id} />
          </Link>
          {user?.id !== reel.profiles.id && (
            <>
              <span aria-hidden="true">·</span>
              <button onClick={toggleFollow} className="text-[15px] font-semibold">{following ? tr("Following") : tr("Follow")}</button>
            </>
          )}
        </div>
        {reel.music && <button type="button" className="mb-1 block" onClick={() => setMusicOn((v) => !v)} aria-label={tr("Play song")}><MusicPlayback music={reel.music} play={musicOn} /></button>}
        {reel.caption && (
          <button type="button" onClick={() => setExpanded((e) => !e)} className="block w-full text-start text-sm drop-shadow">
            <span className={expanded ? "" : "line-clamp-2"}>{reel.caption}</span>
            {!expanded && reel.caption.length > 80 && <span className="font-semibold"> {tr("See more")}</span>}
          </button>
        )}
        <p className="mt-1.5 flex items-center gap-1 text-xs text-white/80"><Music2 className="h-3 w-3" /> {views === 1 ? tr("Original audio · {views} view", { views: views.toLocaleString() }) : tr("Original audio · {views} views", { views: views.toLocaleString() })}</p>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-10 h-0.5 bg-white/30">
        <div className="h-full bg-white" style={{ width: `${progress * 100}%` }} />
      </div>

      {showComments && (
        <div className="absolute inset-x-0 bottom-0 z-30 max-h-[60%] overflow-y-auto rounded-t-2xl bg-black/90 backdrop-blur-md">
          <CommentsSection
            targetType="reel"
            targetId={reel.id}
            ownerId={reel.profiles.id}
            isOpen={showComments}
            onClose={() => setShowComments(false)}
            onCountChange={(n) => setCommentCount(n)}
          />
        </div>
      )}
    </div>
  );
};
