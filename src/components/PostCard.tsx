import { VideoViewer } from "@/components/VideoViewer";
import { deleteMyContent } from "@/lib/delete-content";
import { BLANK_POSTER } from "@/lib/video-poster";
import { IS_LITE, useAutoLoad } from "@/lib/lite";
import { TapToLoad } from "@/components/TapToLoad";
import { GiveAura } from "@/components/GiveAura";
import { PixelBadge } from "@/components/PixelBadge";
import { StyledName } from "@/components/StyledName";
import { useState, useRef, useEffect } from "react";
import { shareUrl } from "@/lib/app-url";
import { CalendarClock, Send, Pencil, Pin, PinOff, Repeat2, Globe, Lock, Users, MessageCircle, Bookmark, MoreHorizontal, Volume2, VolumeX, BookmarkCheck, Share2, Flag, Trash2, Copy, Loader2, Ban, ImageOff, EyeOff, UserRoundPlus, UserRoundX } from "lucide-react";
import { CommentsSection } from "@/components/CommentsSection";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { format, formatDistanceToNow } from "date-fns";
import { useVideoOutro } from "@/components/VideoOutro";
import { useGlobalMute } from "@/hooks/useGlobalMute";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReportDialog } from "@/components/ReportDialog";
import { Textarea } from "@/components/ui/textarea";
import { RichText } from "@/components/RichText";
import { PollBlock, RepostEmbed } from "@/components/PostExtras";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import { TagPeopleDialog, TaggedLine } from "@/components/TagPeople";
import type { TaggedPerson } from "@/lib/posts";
import { COMMENTS_FROM } from "@/lib/reactions";
import { backdropOf, backdropTextSize } from "@/lib/backdrops";
import { db, errMessage } from "@/lib/db";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { POST_AUDIENCES, POST_REACTIONS, getPostReaction, topReactions, type PostAudience, type PostReaction } from "@/lib/reactions";

interface PostCardProps {
  post: {
    id: string;
    image_url: string;
    /** All the photos when there are several; image_url is the first. */
    photos?: string[] | null;
    post_tags?: { user_id: string; profiles: TaggedPerson | null }[];
    video_url?: string;
    media_type?: string;
    caption: string;
    music?: PostMusic | null;
    created_at: string;
    profiles: {
      id: string;
      username: string;
      avatar_url: string;
    };
    likes: { user_id: string; reaction?: string | null }[];
    audience?: string;
    feeling?: string | null;
    location?: string | null;
    is_pinned?: boolean;
    edited_at?: string | null;
    repost_of?: string | null;
    poll_options?: string[] | null;
    backdrop?: string | null;
    comments_from?: string;
    series_id?: string | null;
    episode?: number | null;
    video_series?: { title: string } | null;
  };
  onLikeChange?: () => void;
  isGuest?: boolean;
}

import { SeriesChip } from "@/components/SeriesPicker";
import { MusicPlayback } from "@/components/MusicPlayback";
import type { PostMusic } from "@/lib/music";
import { Music as MusicIcon } from "lucide-react";
import { tr } from "@/lib/i18n";

function PostMusicChip({ music }: { music: PostMusic }) {
  const [on, setOn] = useState(false);
  return (
    <button type="button" onClick={() => setOn((v) => !v)} className="mx-3 mt-2 flex items-center gap-2 text-start sm:mx-4" aria-label={tr("Play song")}>
      {on ? <MusicPlayback music={music} play /> : <span className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs"><MusicIcon className="h-3.5 w-3.5" />{music.artist ? tr("{title} · {artist} · tap to play", { title: music.title, artist: music.artist }) : tr("{title} · tap to play", { title: music.title })}</span>}
    </button>
  );
}

export const PostCard = ({ post, onLikeChange, isGuest }: PostCardProps) => {
  const { user } = useAuth();
  const [reactions, setReactions] = useState(post.likes);
  const myReaction = reactions.find((like) => like.user_id === user?.id);
  const currentReaction = myReaction ? getPostReaction(myReaction.reaction) : null;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [audience, setAudience] = useState(post.audience ?? "public");
  const pickerTimer = useRef<ReturnType<typeof setTimeout>>();
  const longPressed = useRef(false);
  const [loading, setLoading] = useState(false);
  const [muted, setMuted] = useGlobalMute();
  const [viewing, setViewing] = useState(false);
  const [videoLoading, setVideoLoading] = useState(true);
  const [imageLoading, setImageLoading] = useState(true);
  const [imageFailed, setImageFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [commentCount, setCommentCount] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Only authorise and fetch a video once its card is close to the screen, so a long feed
  // doesn't start dozens of large downloads at once.
  const mediaRef = useRef<HTMLDivElement>(null);
  const [nearView, setNearView] = useState(!post.video_url);
  useEffect(() => {
    if (nearView) return;
    const node = mediaRef.current;
    if (!node || typeof IntersectionObserver === "undefined") { setNearView(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setNearView(true); observer.disconnect(); }
    }, { rootMargin: "300px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [nearView]);
  const [showMenu, setShowMenu] = useState(false);
  const [caption, setCaption] = useState(post.caption);
  const [pinned, setPinned] = useState(Boolean(post.is_pinned));
  const [edited, setEdited] = useState(Boolean(post.edited_at));
  const [postedAt, setPostedAt] = useState(post.created_at);
  const scheduled = new Date(postedAt).getTime() > Date.now();
  const [editOpen, setEditOpen] = useState(false);
  const [editText, setEditText] = useState("");
  const [commentsFrom, setCommentsFrom] = useState(post.comments_from ?? "everyone");
  const [editCommentsFrom, setEditCommentsFrom] = useState(commentsFrom);
  const [showComments, setShowComments] = useState(false);
  const [savingPost, setSavingPost] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [tagged, setTagged] = useState(() => (post.post_tags ?? []).flatMap((tag) => tag.profiles ?? []));
  const [tagOpen, setTagOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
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
  const { data: initialCommentCount = 0 } = useQuery({
    queryKey: ["post-comment-count", post.id],
    queryFn: async () => {
      const { count, error } = await supabase.from("comments").select("id", { count: "exact", head: true }).eq("post_id", post.id);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const saved = savedPostIds.includes(post.id);
  // Lite: videos (and photos, if chosen in Data saver) wait for a tap before anything downloads.
  const autoVideos = useAutoLoad("videos");
  const autoPhotos = useAutoLoad("photos");
  const [videoTapped, setVideoTapped] = useState(false);
  const [photoTapped, setPhotoTapped] = useState(false);
  const videoWanted = autoVideos || videoTapped;
  const photoWanted = autoPhotos || photoTapped || post.media_type === "video";
  const { url: securedImageUrl } = useStorageObjectUrl(post.image_url, "posts", photoWanted);
  const { url: securedVideoUrl } = useStorageObjectUrl(post.video_url, "posts", nearView && videoWanted);
  const { overlay: outroOverlay } = useVideoOutro(videoRef);

  useEffect(() => {
    setCommentCount(initialCommentCount);
  }, [initialCommentCount]);

  useEffect(() => {
    setImageFailed(false);
    setVideoFailed(false);
    setImageLoading(true);
    setVideoLoading(true);
  }, [post.id, securedImageUrl, securedVideoUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          if (autoVideos || videoTapped) video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      { threshold: [0, 0.6, 1] }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [securedVideoUrl, autoVideos, videoTapped]);


  useEffect(() => {
    setReactions(post.likes);
  }, [post.likes]);

  useEffect(() => () => clearTimeout(pickerTimer.current), []);

  const handleReact = async (next: PostReaction | null) => {
    setPickerOpen(false);
    if (!user || isGuest) {
      toast.info(tr("Sign in to react to posts"));
      return;
    }
    if (loading) return;
    const previous = reactions;
    const others = reactions.filter((like) => like.user_id !== user.id);
    setReactions(next ? [...others, { user_id: user.id, reaction: next }] : others);
    setLoading(true);
    try {
      const { error } = !next
        ? await supabase.from("likes").delete().eq("post_id", post.id).eq("user_id", user.id)
        : myReaction
          ? await supabase.from("likes").update({ reaction: next }).eq("post_id", post.id).eq("user_id", user.id)
          : await supabase.from("likes").insert({ post_id: post.id, user_id: user.id, reaction: next });
      if (error) throw error;
      onLikeChange?.();
    } catch (error: unknown) {
      console.error("[post-card] Could not update reaction", error);
      setReactions(previous);
      toast.error(tr("Failed to update reaction"));
    } finally {
      setLoading(false);
    }
  };

  const openPickerSoon = (delay: number, fromTouch = false) => {
    clearTimeout(pickerTimer.current);
    pickerTimer.current = setTimeout(() => {
      if (fromTouch) longPressed.current = true;
      setPickerOpen(true);
    }, delay);
  };

  const closePickerSoon = () => {
    clearTimeout(pickerTimer.current);
    pickerTimer.current = setTimeout(() => setPickerOpen(false), 300);
  };

  const handleReactButtonClick = () => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    clearTimeout(pickerTimer.current);
    void handleReact(currentReaction ? null : "like");
  };

  const reactionSummary = topReactions(reactions);
  const AudienceIcon = audience === "only_me" ? Lock : audience === "friends" ? Users : Globe;
  const audienceLabel = POST_AUDIENCES.find((option) => option.key === audience)?.label ?? tr("Public");

  const handleAudienceChange = async (next: PostAudience) => {
    setShowMenu(false);
    if (next === audience) return;
    const previous = audience;
    setAudience(next);
    const { error } = await supabase.from("posts").update({ audience: next }).eq("id", post.id);
    if (error) {
      console.error("[post-card] Could not change audience", error);
      setAudience(previous);
      toast.error(tr("Could not change who can see this post."));
      return;
    }
    toast.success(tr("Post is now visible to: {label}", { label: POST_AUDIENCES.find((option) => option.key === next)?.label }));
  };

  const isVideo = post.media_type === "video" && securedVideoUrl && !videoFailed;
  const isOwnPost = user?.id === post.profiles.id;
  const photos = !post.video_url && post.photos && post.photos.length > 1 ? post.photos : null;
  const backdrop = backdropOf(post.backdrop, caption);
  if (blocked) return null;

  const handleHide = async (hide: boolean) => {
    setShowMenu(false);
    if (!user || isGuest) return void toast.info(tr("Sign in to hide posts"));
    setHidden(hide);
    const { error } = hide
      ? await db.from("hidden_posts").upsert({ user_id: user.id, post_id: post.id }, { ignoreDuplicates: true })
      : await db.from("hidden_posts").delete().eq("user_id", user.id).eq("post_id", post.id);
    if (!error) return;
    console.error("[post-card] Could not change whether the post is hidden", error);
    setHidden(!hide);
    toast.error(hide ? tr("Couldn't hide this post. Try again.") : tr("Couldn't bring it back. Try again."));
  };
  if (hidden) {
    return (
      <Card className="flex items-center justify-between gap-3 border border-white/10 bg-white/[0.04] p-4 text-sm text-zinc-300">
        <span className="flex items-center gap-2"><EyeOff className="h-4 w-4 shrink-0" />{tr("Post hidden. You won't see it in your feed.")}</span>
        <Button size="sm" variant="outline" onClick={() => void handleHide(false)}>{tr("Undo")}</Button>
      </Card>
    );
  }

  const saveTags = async (people: TaggedPerson[]) => {
    const { error } = await db.rpc("tag_people", { _post: post.id, _people: people.map((person) => person.id) });
    if (error) return void toast.error(errMessage(error, tr("Couldn't save the tags")));
    // Someone who took their tag off before can't be tagged here again, so show what was really saved.
    const { data } = await db.from("post_tags").select("profiles:user_id (id, username)").eq("post_id", post.id);
    const saved = ((data ?? []) as unknown as { profiles: TaggedPerson | null }[]).flatMap((tag) => tag.profiles ?? []);
    setTagged(saved);
    setTagOpen(false);
    if (people.some((person) => !saved.some((other) => other.id === person.id))) toast.info(tr("Some people can't be tagged in this post"));
    else toast.success(tr("Tags saved"));
  };
  const removeMyTag = async () => {
    setShowMenu(false);
    const { error } = await db.rpc("remove_my_tag", { _post: post.id });
    if (error) return void toast.error(errMessage(error, tr("Couldn't remove your tag")));
    setTagged((current) => current.filter((person) => person.id !== user?.id));
    toast.success(tr("Your tag is gone from this post"));
  };

  const handleDelete = async () => {
    if (!user || !isOwnPost) return;
    try {
      await deleteMyContent("post", post.id);
      toast.success(tr("Post deleted"));
      onLikeChange?.();
    } catch {
      toast.error(tr("Failed to delete post"));
    }
    setShowMenu(false);
  };

  const handleEditSave = async () => {
    const { error } = await db.from("posts").update({ ...(editText !== caption ? { caption: editText, edited_at: new Date().toISOString() } : {}), comments_from: editCommentsFrom }).eq("id", post.id);
    if (error) return toast.error(errMessage(error, tr("Couldn't save changes")));
    if (editText !== caption) setEdited(true);
    setCaption(editText); setCommentsFrom(editCommentsFrom); setEditOpen(false); toast.success(tr("Post updated"));
  };

  const handleTogglePin = async () => {
    setShowMenu(false);
    const next = !pinned;
    if (next) await db.from("posts").update({ is_pinned: false }).eq("user_id", post.profiles.id).eq("is_pinned", true);
    const { error } = await db.from("posts").update({ is_pinned: next }).eq("id", post.id);
    if (error) return toast.error(errMessage(error, tr("Couldn't update pin")));
    setPinned(next); toast.success(next ? tr("Pinned to your profile") : tr("Unpinned")); onLikeChange?.();
  };

  const handlePublishNow = async () => {
    setShowMenu(false);
    const { data, error } = await db.from("posts").update({ created_at: new Date().toISOString() }).eq("id", post.id).select("created_at").single();
    if (error) return toast.error(errMessage(error, tr("Couldn't publish the post")));
    setPostedAt((data as { created_at: string }).created_at); toast.success(tr("Post published")); onLikeChange?.();
  };

  const handleRepost = async () => {
    setShowMenu(false);
    if (!user || isGuest) return toast.info(tr("Sign in to repost"));
    const target = post.repost_of ?? post.id;
    const { error } = await db.from("posts").insert({ user_id: user.id, repost_of: target, media_type: "image", caption: "", audience: "public" });
    if (error) return toast.error(errMessage(error, tr("Couldn't repost")));
    toast.success(tr("Reposted to your timeline")); onLikeChange?.();
  };

  const handleShare = async () => {
    setShowMenu(false);
    const url = shareUrl(`/post/${post.id}`);
    try {
      if (navigator.share) {
        await navigator.share({ title: tr("Post by {username}", { username: post.profiles.username }), text: post.caption || "", url });
        return;
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(tr("Link copied — paste it anywhere to share!"));
    } catch {
      window.prompt(tr("Copy this link to share:"), url);
    }
  };

  const handleSave = async () => {
    if (!user || isGuest) {
      toast.info(tr("Sign in to save posts"));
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
      toast.error(tr("Could not update saved posts."));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["saved-post-ids", user.id] });
    toast.success(saved ? tr("Removed from saved") : tr("Post saved"));
  };

  const handleBlock = async () => {
    if (!user || isGuest) {
      toast.info(tr("Sign in to block accounts"));
      return;
    }
    if (!window.confirm(tr("Block @{username}? You won't see each other's posts or be able to follow one another.", { username: post.profiles.username }))) return;
    const { error } = await supabase.rpc("block_user", { p_target_id: post.profiles.id });
    if (error) {
      console.error("[post-card] Could not block account", error);
      toast.error(tr("Could not block this account."));
      return;
    }
    setBlocked(true);
    toast.success(tr("@{username} blocked", { username: post.profiles.username }));
  };

  const handleCopyLink = async () => {
    await navigator.clipboard.writeText(shareUrl(`/post/${post.id}`));
    toast.success(tr("Link copied!"));
    setShowMenu(false);
  };

  return (
    <Card className="overflow-hidden border border-white/10 bg-white/[0.04] text-white shadow-[0_8px_32px_rgba(0,0,0,0.6)] backdrop-blur-xl transition-shadow duration-300 hover:shadow-[0_12px_40px_rgba(0,0,0,0.65)]">
      <div className="flex items-center justify-between bg-gradient-to-r from-fuchsia-500/15 via-rose-400/10 to-amber-400/10 p-3 sm:p-4">
        <Link to={`/profile/${post.profiles.id}`} className="flex items-center gap-3">
          <Avatar className="ring-2 ring-fuchsia-400/70 ring-offset-2 ring-offset-[#09090b]">
            <AvatarImage src={post.profiles.avatar_url} />
            <AvatarFallback>
              {post.profiles.username.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="flex flex-col">
            <span className="font-semibold text-white"><StyledName userId={post.profiles.id} name={post.profiles.username} /><span className="ms-1 inline-block align-middle"><PixelBadge userId={post.profiles.id} /></span>{post.feeling && <span className="font-normal text-zinc-300"> {tr("is feeling {feeling}", { feeling: post.feeling })}</span>}{post.location && <span className="font-normal text-zinc-300"> {tr("· at {location}", { location: post.location })}</span>}</span>
            <span className="flex items-center gap-1 text-[11px] text-zinc-400">
              {pinned && <Pin className="h-3 w-3 text-fuchsia-300" aria-label={tr("Pinned")} />}
              {scheduled
                ? <span className="flex items-center gap-1 text-amber-300"><CalendarClock className="h-3 w-3" /> {tr("Scheduled for {format}", { format: format(new Date(postedAt), "PPp") })}</span>
                : formatDistanceToNow(new Date(postedAt), { addSuffix: true })}{edited && tr(" · edited")} · <AudienceIcon className="h-3 w-3" aria-label={tr("Visible to: {audienceLabel}", { audienceLabel })} />
            </span>
          </span>
        </Link>
        <div className="relative flex shrink-0">
          {!isOwnPost && user && <GiveAura compact userId={post.profiles.id} username={post.profiles.username} />}
          <Button variant="ghost" size="icon" aria-label={tr("Post options")} onClick={() => setShowMenu(!showMenu)}>
            <MoreHorizontal className="h-5 w-5" />
          </Button>
          {showMenu && (
            <div className="absolute end-0 top-full z-50 mt-1 min-w-[160px] overflow-hidden rounded-lg border border-white/10 bg-[#15131a]/95 shadow-lg backdrop-blur-xl">
              <button onClick={handleShare} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                <Share2 className="h-4 w-4" /> {tr("Share")}
              </button>
              <button onClick={() => void handleRepost()} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                <Repeat2 className="h-4 w-4" /> {tr("Repost to my timeline")}
              </button>
              <button onClick={handleCopyLink} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                <Copy className="h-4 w-4" /> {tr("Copy Link")}
              </button>
              {tagged.some((person) => person.id === user?.id) && (
                <button onClick={() => void removeMyTag()} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                  <UserRoundX className="h-4 w-4" /> {tr("Remove my tag")}
                </button>
              )}
              {!isOwnPost && (
                <>
                  {user && !isGuest && <button onClick={() => void handleHide(true)} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                    <EyeOff className="h-4 w-4" /> {tr("Hide post")}
                  </button>}
                  <button onClick={() => { setReportOpen(true); setShowMenu(false); }} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2 text-destructive">
                    <Flag className="h-4 w-4" /> {tr("Report")}
                  </button>
                  <button onClick={() => { setShowMenu(false); void handleBlock(); }} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2 text-destructive">
                    <Ban className="h-4 w-4" /> {tr("Block @{username}", { username: post.profiles.username })}
                  </button>
                </>
              )}
              {isOwnPost && (
                <div className="border-y border-white/10 py-1">
                  <p className="px-4 py-1 text-[11px] uppercase tracking-wide text-zinc-500">{tr("Who can see this")}</p>
                  {POST_AUDIENCES.map((option) => (
                    <button key={option.key} onClick={() => void handleAudienceChange(option.key)} className={`w-full px-4 py-2 text-sm hover:bg-accent/10 flex items-center justify-between gap-2 ${audience === option.key ? "text-fuchsia-200" : ""}`}>
                      {option.label}
                      {audience === option.key && <span aria-label={tr("Current audience")}>✓</span>}
                    </button>
                  ))}
                </div>
              )}
              {isOwnPost && (
                <>
                  {scheduled && (
                    <button onClick={() => void handlePublishNow()} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                      <Send className="h-4 w-4" /> {tr("Publish now")}
                    </button>
                  )}
                  <button onClick={() => { setEditText(caption); setEditCommentsFrom(commentsFrom); setEditOpen(true); setShowMenu(false); }} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                    <Pencil className="h-4 w-4" /> {tr("Edit post")}
                  </button>
                  {!post.repost_of && <button onClick={() => { setTagOpen(true); setShowMenu(false); }} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                    <UserRoundPlus className="h-4 w-4" /> {tr("Tag people")}
                  </button>}
                  <button onClick={() => void handleTogglePin()} className="w-full px-4 py-2.5 text-sm hover:bg-accent/10 flex items-center gap-2">
                    {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />} {pinned ? tr("Unpin from profile") : tr("Pin to profile")}
                  </button>
                </>
              )}
              {isOwnPost && (
                <button onClick={handleDelete} className="w-full px-4 py-2.5 text-sm hover:bg-destructive/10 flex items-center gap-2 text-destructive">
                  <Trash2 className="h-4 w-4" /> {tr("Delete")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <TaggedLine people={tagged} />
      {post.music && <PostMusicChip music={post.music} />}
      {post.repost_of && <RepostEmbed postId={post.repost_of} />}
      {!post.repost_of && post.poll_options && post.poll_options.length > 1 && (
        <>
          {caption && <p className="px-3 pb-2 pt-3 text-base font-medium text-zinc-100 sm:px-4"><RichText text={caption} /></p>}
          <PollBlock postId={post.id} options={post.poll_options} />
        </>
      )}
      {!post.repost_of && !post.poll_options && !post.image_url && !post.video_url && caption && (
        backdrop
          ? <div className="flex min-h-[260px] items-center justify-center px-6 py-10 sm:min-h-[320px] sm:px-10" style={{ background: backdrop.css }}>
              <p className={`whitespace-pre-wrap break-words text-center font-bold leading-snug text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] [overflow-wrap:anywhere] [&_a]:text-white [&_a]:underline ${backdropTextSize(caption)}`}><RichText text={caption} /></p>
            </div>
          : <p className="whitespace-pre-wrap break-words px-3 py-6 text-lg leading-relaxed text-zinc-100 sm:px-4"><RichText text={caption} /></p>
      )}
      {(post.image_url || post.video_url) && !post.repost_of && <div ref={mediaRef} className="relative aspect-[4/5] w-full overflow-hidden bg-black/50">
      {IS_LITE && post.media_type === "video" && !videoWanted ? (
        <TapToLoad kind="video" onLoad={() => { setVideoTapped(true); setNearView(true); }} />
      ) : IS_LITE && post.media_type !== "video" && post.image_url && !photoWanted ? (
        <TapToLoad kind="photo" onLoad={() => setPhotoTapped(true)} />
      ) : post.media_type === "video" && !securedVideoUrl && !videoFailed ? (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/80">
          <Loader2 className="h-8 w-8 animate-spin text-white/80" />
        </div>
      ) : isVideo ? (
        <div className="absolute inset-0">
          {videoLoading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-zinc-900/80">
              <Loader2 className="h-8 w-8 animate-spin text-white/80" />
            </div>
          )}
          <video
            poster={BLANK_POSTER}
            ref={videoRef}
            src={securedVideoUrl ?? undefined}
            className="h-full w-full object-cover"
            muted={muted}
            playsInline
            preload="metadata"
            onLoadedData={() => setVideoLoading(false)}
            onWaiting={() => setVideoLoading(true)}
            onPlaying={() => setVideoLoading(false)}
            onError={() => { setVideoFailed(true); setVideoLoading(false); }}
            onClick={() => { videoRef.current?.pause(); setViewing(true); }}
            aria-label={tr("Watch full screen")}
          />
          {outroOverlay}
          <Button
            variant="ghost"
            size="icon"
            className="absolute bottom-3 end-3 bg-black/60 text-white hover:bg-black/80 rounded-full h-9 w-9 z-20"
            onClick={(e) => {
              e.stopPropagation();
              setMuted(!muted);
            }}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </Button>
        </div>
      ) : photos ? <PhotoCarousel photos={photos} alt={tr("Post by {username}", { username: post.profiles.username })} /> : securedImageUrl && !imageFailed ? (
        <div className="absolute inset-0">
          {imageLoading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-zinc-900/80">
              <Loader2 className="h-8 w-8 animate-spin text-white/80" />
            </div>
          )}
          <img
            src={securedImageUrl}
            alt={tr("Post by {username}", { username: post.profiles.username })}
            loading="lazy"
            decoding="async"
            onLoad={() => setImageLoading(false)}
            onError={() => { setImageFailed(true); setImageLoading(false); }}
            className="h-full w-full object-cover"
          />
        </div>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-900 via-zinc-950 to-fuchsia-950/30 text-zinc-400">
          <ImageOff className="h-8 w-8" />
          <span className="text-sm">{tr("Media unavailable")}</span>
        </div>
      )}
      </div>}
      {post.series_id && post.video_series && <div className="px-3 pt-3 sm:px-4"><SeriesChip video={post} className="bg-primary/15 text-primary hover:bg-primary/25" /></div>}
      {viewing && <VideoViewer start={post} onClose={() => setViewing(false)} />}

      <div className="space-y-2 p-3 sm:p-4">
        <div className="grid grid-cols-4 gap-0.5 sm:gap-1">
          <div
            className="relative"
            onMouseEnter={() => openPickerSoon(450)}
            onMouseLeave={closePickerSoon}
          >
            {pickerOpen && (
              <div
                role="menu"
                aria-label={tr("Choose a reaction")}
                className="absolute bottom-full start-0 z-30 mb-2 flex gap-1 rounded-full border border-white/10 bg-[#15131a]/95 px-2 py-1.5 shadow-xl backdrop-blur-xl"
                onMouseEnter={() => clearTimeout(pickerTimer.current)}
                onMouseLeave={closePickerSoon}
              >
                {POST_REACTIONS.map((reaction) => (
                  <button
                    key={reaction.key}
                    role="menuitem"
                    type="button"
                    aria-label={reaction.label}
                    title={reaction.label}
                    onClick={() => void handleReact(reaction.key)}
                    className={`rounded-full p-1 text-2xl leading-none transition-transform hover:-translate-y-1 hover:scale-125 ${currentReaction?.key === reaction.key ? "bg-white/15" : ""}`}
                  >
                    {reaction.emoji}
                  </button>
                ))}
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleReactButtonClick}
              onTouchStart={() => { longPressed.current = false; openPickerSoon(400, true); }}
              onTouchEnd={() => clearTimeout(pickerTimer.current)}
              onContextMenu={(event) => event.preventDefault()}
              disabled={loading}
              aria-label={currentReaction ? tr("Remove {label} reaction", { label: currentReaction.label }) : tr("Like post (hold for more reactions)")}
              className={`w-full gap-1 px-0 hover:bg-white/5 sm:gap-2 ${currentReaction ? currentReaction.color : "text-zinc-300"}`}
            >
              <span className="text-base leading-none sm:text-lg" aria-hidden>{currentReaction ? currentReaction.emoji : "👍"}</span>
              <span className="text-[11px] font-medium sm:text-sm">{currentReaction ? currentReaction.label : tr("Like")}</span>
            </Button>
          </div>
          <Button variant="ghost" size="sm" onClick={() => isGuest ? toast.info(tr("Sign in to comment")) : setShowComments(!showComments)} aria-label={tr("Comment on post")} className="gap-1 px-0 text-zinc-300 hover:bg-fuchsia-400/10 hover:text-fuchsia-200 sm:gap-2">
            <MessageCircle className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" /><span className="text-[11px] sm:text-sm">{tr("Comment")}</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={handleShare} aria-label={tr("Share post")} className="gap-1 px-0 text-zinc-300 hover:bg-amber-400/10 hover:text-amber-200 sm:gap-2">
            <Share2 className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" /><span className="text-[11px] sm:text-sm">{tr("Share")}</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void handleSave()} disabled={savingPost} aria-label={saved ? tr("Remove saved post") : tr("Save post")} className="gap-1 px-0 text-zinc-300 hover:bg-amber-400/10 hover:text-amber-200 sm:gap-2">
            {saved ? <BookmarkCheck className="h-4 w-4 shrink-0 text-fuchsia-300 sm:h-5 sm:w-5" /> : <Bookmark className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />}<span className="text-[11px] sm:text-sm">{tr("Bookmark")}</span>
          </Button>
        </div>

        <div className="space-y-1.5 pt-1">
          <p className="text-xs text-zinc-400"><span className="inline-flex items-center gap-1 font-medium text-zinc-200">{reactionSummary.length > 0 && <span aria-hidden className="tracking-tighter">{reactionSummary.map((reaction) => reaction.emoji).join("")}</span>}{reactions.length === 1 ? tr("{count} reaction", { count: reactions.length.toLocaleString() }) : tr("{count} reactions", { count: reactions.length.toLocaleString() })}</span><span className="px-2">·</span><button onClick={() => setShowComments(true)} className="hover:text-white">{tr("{commentCount} comments", { commentCount: commentCount.toLocaleString() })}</button></p>
          <p className="text-sm leading-relaxed text-zinc-200">
            <Link to={`/profile/${post.profiles.id}`} className="font-semibold me-2">
              {post.profiles.username}
            </Link>
            {(post.image_url || post.video_url || post.repost_of) && !post.poll_options && <RichText text={caption} />}
          </p>
        </div>
      </div>

      <CommentsSection targetType="post" targetId={post.id} isOpen={showComments} onClose={() => setShowComments(false)} onCountChange={setCommentCount} ownerId={post.profiles.id} commentsFrom={commentsFrom} />
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Edit post")}</DialogTitle></DialogHeader>
          <Textarea value={editText} onChange={(event) => setEditText(event.target.value)} maxLength={2200} rows={5} aria-label={tr("Caption")} />
          <label className="block space-y-1 text-sm"><span className="text-muted-foreground">{tr("Who can comment?")}</span>
            <select value={editCommentsFrom} onChange={(event) => setEditCommentsFrom(event.target.value)} className="w-full rounded-md border border-white/15 bg-transparent p-2 text-sm">
              {COMMENTS_FROM.map((option) => <option key={option.key} value={option.key} className="text-black">{option.label}</option>)}
            </select>
          </label>
          <Button onClick={() => void handleEditSave()}>{tr("Save changes")}</Button>
        </DialogContent>
      </Dialog>
      {isOwnPost && <TagPeopleDialog open={tagOpen} onOpenChange={setTagOpen} tagged={tagged} onSave={saveTags} />}
      <ReportDialog type="post" id={post.id} open={reportOpen} onOpenChange={setReportOpen} />
    </Card>
  );
};
