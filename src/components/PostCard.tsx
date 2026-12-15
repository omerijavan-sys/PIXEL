import { useState, useRef, useEffect } from "react";
import { Heart, MessageCircle, Send, Bookmark, MoreHorizontal, Volume2, VolumeX, BookmarkCheck, Share2, Flag, Trash2, Copy, Loader2, Ban } from "lucide-react";
import { CommentsSection } from "@/components/CommentsSection";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { useVideoOutro } from "@/components/VideoOutro";
import { useGlobalMute } from "@/hooks/useGlobalMute";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useQuery, useQueryClient } from "@tanstack/react-query";

interface PostCardProps {
  post: {
    id: string;
    image_url: string;
    video_url?: string;
    media_type?: string;
    caption: string;
    created_at: string;
    profiles: {
      id: string;
      username: string;
      avatar_url: string;
    };
    likes: { user_id: string }[];
  };
  onLikeChange?: () => void;
  isGuest?: boolean;
}

export const PostCard = ({ post, onLikeChange, isGuest }: PostCardProps) => {
  const { user } = useAuth();
  const [liked, setLiked] = useState(
    post.likes.some((like) => like.user_id === user?.id)
  );
  const [likeCount, setLikeCount] = useState(post.likes.length);
  const [loading, setLoading] = useState(false);
  const [muted, setMuted] = useGlobalMute();
  const [videoLoading, setVideoLoading] = useState(true);
  const [imageLoading, setImageLoading] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [savingPost, setSavingPost] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reporting, setReporting] = useState(false);
  const queryClient = useQueryClient();
  const { data: savedPostIds = [] } = useQuery({
    queryKey: ["saved-post-ids", user?.id],
    enabled: !!user && !isGuest,
    queryFn: async () => {
      const { data, error } = await supabase.from("saved_posts").select("post_id").eq("user_id", user!.id);
      if (error) throw error;
      return data.map(({ post_id }) => post_id);
    },
  });
  const saved = savedPostIds.includes(post.id);
  const { url: securedImageUrl } = useStorageObjectUrl(post.image_url, "posts");
  const { url: securedVideoUrl } = useStorageObjectUrl(post.video_url, "posts");
  const { overlay: outroOverlay } = useVideoOutro(videoRef);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      { threshold: [0, 0.6, 1] }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [securedVideoUrl]);


  const handleLike = async () => {
    if (!user || isGuest) {
      if (isGuest) toast.info("Sign in to like posts");
      return;
    }
    
    setLoading(true);
    try {
      if (liked) {
        const { error } = await supabase
          .from("likes")
          .delete()
          .eq("post_id", post.id)
          .eq("user_id", user.id);
        if (error) throw error;
        setLiked(false);
        setLikeCount((prev) => prev - 1);
      } else {
        const { error } = await supabase
          .from("likes")
          .insert({ post_id: post.id, user_id: user.id });
        if (error) throw error;
        setLiked(true);
        setLikeCount((prev) => prev + 1);
      }
      onLikeChange?.();
    } catch (error: unknown) {
      console.error("[post-card] Could not update like", error);
      toast.error("Failed to update like");
    } finally {
      setLoading(false);
    }
  };

  const isVideo = post.media_type === "video" && securedVideoUrl;
  const isOwnPost = user?.id === post.profiles.id;
  if (blocked) return null;

  const handleDelete = async () => {
    if (!user || !isOwnPost) return;
    try {
      const { error } = await supabase.from("posts").delete().eq("id", post.id);
      if (error) throw error;
      toast.success("Post deleted");
      onLikeChange?.();
    } catch {
      toast.error("Failed to delete post");
    }
    setShowMenu(false);
  };

  const handleShare = async () => {
    setShowMenu(false);
    const url = `${window.location.origin}/profile/${post.profiles.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Post by ${post.profiles.username}`, text: post.caption || "", url });
        return;
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied — paste it anywhere to share!");
    } catch {
      window.prompt("Copy this link to share:", url);
    }
  };

  const handleSave = async () => {
    if (!user || isGuest) {
      toast.info("Sign in to save posts");
      return;
    }
    if (savingPost) return;
    setSavingPost(true);
    const result = saved
      ? await supabase.from("saved_posts").delete().eq("user_id", user.id).eq("post_id", post.id)
      : await supabase.from("saved_posts").insert({ user_id: user.id, post_id: post.id });
    setSavingPost(false);
    if (result.error) {
      console.error("[post-card] Could not update saved status", result.error);
      toast.error("Could not update saved posts.");
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["saved-post-ids", user.id] });
    toast.success(saved ? "Removed from saved" : "Post saved");
  };

  const handleReport = async () => {
    if (!user || isGuest) {
      toast.info("Sign in to report posts");
      return;
    }
    if (!reportReason || reporting) return;
    setReporting(true);
    const { error } = await supabase.from("content_reports").insert({
      reporter_id: user.id,
      target_user_id: post.profiles.id,
      post_id: post.id,
      reason: reportReason,
      details: reportDetails.trim(),
    });
    setReporting(false);
    if (error) {
      console.error("[post-card] Could not submit report", error);
      toast.error("Could not submit report.");
      return;
    }
    setReportOpen(false);
    setReportReason("");
    setReportDetails("");
    toast.success("Report submitted for review.");
  };

  const handleBlock = async () => {
    if (!user || isGuest) {
      toast.info("Sign in to block accounts");
      return;
    }
    if (!window.confirm(`Block @${post.profiles.username}? You won't see each other's posts or be able to follow one another.`)) return;
    const { error } = await supabase.rpc("block_user", { p_target_id: post.profiles.id });
    if (error) {
      console.error("[post-card] Could not block account", error);
      toast.error("Could not block this account.");
      return;
    }
    setBlocked(true);
    toast.success(`@${post.profiles.username} blocked`);
  };

  const handleCopyLink = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/profile/${post.profiles.id}`);
    toast.success("Link copied!");
    setShowMenu(false);
  };

  return (
    <Card className="overflow-hidden shadow-card hover:shadow-elevated transition-shadow duration-300">
      <div className="p-4 flex items-center justify-between">
        <Link to={`/profile/${post.profiles.id}`} className="flex items-center gap-3">
          <Avatar>
            <AvatarImage src={post.profiles.avatar_url} />
            <AvatarFallback>
              {post.profiles.username.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="font-semibold">{post.profiles.username}</span>
        </Link>
        <div className="relative">
          <Button variant="ghost" size="icon" onClick={() => setShowMenu(!showMenu)}>
            <MoreHorizontal className="h-5 w-5" />
          </Button>
          {showMenu && (
            <div className="absolute right-0 top-full mt-1 glass rounded-lg border border-border shadow-lg z-50 overflow-hidden min-w-[160px]">
              <button onClick={handleShare} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                <Share2 className="h-4 w-4" /> Share
              </button>
              <button onClick={handleCopyLink} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                <Copy className="h-4 w-4" /> Copy Link
              </button>
              {!isOwnPost && (
                <>
                  <button onClick={() => { setReportOpen(true); setShowMenu(false); }} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2 text-destructive">
                    <Flag className="h-4 w-4" /> Report
                  </button>
                  <button onClick={() => { setShowMenu(false); void handleBlock(); }} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2 text-destructive">
                    <Ban className="h-4 w-4" /> Block @{post.profiles.username}
                  </button>
                </>
              )}
              {isOwnPost && (
                <button onClick={handleDelete} className="w-full px-4 py-2.5 text-sm hover:bg-destructive/10 flex items-center gap-2 text-destructive">
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {isVideo ? (
        <div className="relative bg-black/40">
          {videoLoading && (
            <div className="absolute inset-0 flex items-center justify-center z-10">
              <Loader2 className="h-8 w-8 animate-spin text-white/80" />
            </div>
          )}
          <video
            ref={videoRef}
            src={securedVideoUrl ?? undefined}
            className="w-full aspect-[4/5] object-cover"
            muted={muted}
            playsInline
            preload="metadata"
            onLoadedData={() => setVideoLoading(false)}
            onWaiting={() => setVideoLoading(true)}
            onPlaying={() => setVideoLoading(false)}
          />
          {outroOverlay}
          <Button
            variant="ghost"
            size="icon"
            className="absolute bottom-3 right-3 bg-black/60 text-white hover:bg-black/80 rounded-full h-9 w-9 z-20"
            onClick={(e) => {
              e.stopPropagation();
              setMuted(!muted);
            }}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </Button>
        </div>
      ) : (
        <div className="relative bg-black/20">
          {imageLoading && (
            <div className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-white/80" />
            </div>
          )}
          <img
            src={securedImageUrl ?? undefined}
            alt="Post"
            loading="lazy"
            onLoad={() => setImageLoading(false)}
            className="w-full aspect-[4/5] object-cover"
          />
        </div>
      )}

      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={handleLike} disabled={loading} className="group">
              <Heart className={`h-6 w-6 transition-colors ${liked ? "fill-red-500 text-red-500" : "group-hover:text-muted-foreground"}`} />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => isGuest ? toast.info("Sign in to comment") : setShowComments(!showComments)}>
              <MessageCircle className="h-6 w-6" />
            </Button>
            <Button variant="ghost" size="icon" onClick={handleShare}>
              <Send className="h-6 w-6" />
            </Button>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void handleSave()} disabled={savingPost} aria-label={saved ? "Remove saved post" : "Save post"}>
            {saved ? <BookmarkCheck className="h-6 w-6 text-primary" /> : <Bookmark className="h-6 w-6" />}
          </Button>
        </div>

        <div className="space-y-1">
          <p className="font-semibold text-sm">{likeCount} likes</p>
          <p className="text-sm">
            <Link to={`/profile/${post.profiles.id}`} className="font-semibold mr-2">
              {post.profiles.username}
            </Link>
            {post.caption}
          </p>
          <p className="text-xs text-muted-foreground">
            {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
          </p>
        </div>
      </div>

      <CommentsSection postId={post.id} isOpen={showComments} onClose={() => setShowComments(false)} />
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Report this post</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Select value={reportReason} onValueChange={setReportReason}>
              <SelectTrigger aria-label="Report reason"><SelectValue placeholder="Choose a reason" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="spam">Spam</SelectItem>
                <SelectItem value="harassment">Harassment or bullying</SelectItem>
                <SelectItem value="hate">Hate speech</SelectItem>
                <SelectItem value="nudity">Nudity or sexual content</SelectItem>
                <SelectItem value="violence">Violence or dangerous content</SelectItem>
                <SelectItem value="scam">Scam or fraud</SelectItem>
                <SelectItem value="other">Something else</SelectItem>
              </SelectContent>
            </Select>
            <Textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={1000} placeholder="Optional details for the review team" />
            <Button className="w-full" disabled={!reportReason || reporting} onClick={() => void handleReport()}>
              {reporting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit report"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
};
