import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Loader2, Volume2, VolumeX, X } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useGlobalMute } from "@/hooks/useGlobalMute";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { BLANK_POSTER } from "@/lib/video-poster";
import { DubControls } from "@/components/DubControls";
import { SeriesChip } from "@/components/SeriesPicker";
import { normalizePosts, queryFeed } from "@/lib/posts";
import type { ViewerVideo } from "@/lib/series";
import { tr } from "@/lib/i18n";
import { IS_LITE } from "@/lib/lite";

const PAGE = 8;

/** One video, as tall as the screen. Plays while it's the one in view; `onEnded` goes on to the next instead of starting again. */
const Slide = ({ post, active, near, muted, onMute, onSound, onEnded }: { post: ViewerVideo; active: boolean; near: boolean; muted: boolean; onMute: () => void; onSound: () => void; onEnded?: () => void }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);
  // The one in view and its neighbours load (only the one in view on PIXEL Lite); the rest wait.
  const { url } = useStorageObjectUrl(post.video_url, post.kind === "reel" ? "reels" : "posts", near);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active && !paused) video.play().catch(() => undefined);
    else video.pause();
  }, [active, paused, url]);
  useEffect(() => { if (!active) setPaused(false); }, [active]);

  return (
    <section className="relative flex h-full w-full shrink-0 snap-start snap-always items-center justify-center bg-black" aria-label={tr("Video by {username}", { username: post.profiles.username })}>
      {url && (
        <video ref={ref} src={url} poster={BLANK_POSTER} loop={!onEnded} onEnded={onEnded} playsInline muted={muted} preload="metadata"
          onLoadedData={() => setLoading(false)} onWaiting={() => setLoading(true)} onPlaying={() => setLoading(false)}
          onClick={() => setPaused((now) => !now)} className="h-full w-full object-contain" />
      )}
      {(loading || !url) && <Loader2 className="pointer-events-none absolute h-8 w-8 animate-spin text-white/70" />}
      {paused && <span className="pointer-events-none absolute rounded-full bg-black/50 px-4 py-2 text-sm text-white">{tr("Paused")}</span>}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-white">
        {post.series_id && <div className="pointer-events-auto mb-2 pe-14"><SeriesChip video={post} className="bg-white/20 text-white backdrop-blur" /></div>}
        <Link to={`/profile/${post.profiles.id}`} className="pointer-events-auto flex w-fit items-center gap-2 font-semibold">
          <Avatar className="h-8 w-8"><AvatarImage src={post.profiles.avatar_url || undefined} alt="" /><AvatarFallback>{post.profiles.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
          &lrm;@{post.profiles.username}
        </Link>
        {post.caption && <p className="mt-2 line-clamp-3 max-w-xl whitespace-pre-wrap text-sm text-white/90">{post.caption}</p>}
        <Link to={post.kind === "reel" ? `/reels/${post.id}` : `/post/${post.id}`} className="pointer-events-auto mt-2 inline-block text-xs text-white/70 underline">{post.kind === "reel" ? tr("Open reel") : tr("Open post")}</Link>
      </div>
      <button type="button" onClick={onMute} aria-label={muted ? tr("Unmute") : tr("Mute")}
        className="absolute bottom-[calc(1.5rem+env(safe-area-inset-bottom))] end-4 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white">
        {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>
      <DubControls videoRef={ref} kind={post.kind ?? "post"} id={post.id} series={post.series_id} active={active} muted={muted} onSound={onSound}
        buttonClass="absolute bottom-[calc(4.75rem+env(safe-area-inset-bottom))] end-4 z-10" wordsClass="absolute inset-x-0 bottom-[calc(11rem+env(safe-area-inset-bottom))]" />
    </section>
  );
};

/**
 * A video post full screen. Swiping up goes on to more video posts, newest first, like Reels.
 * With `episodes` it shows those instead, in order, and each one starts the next. The phone's back button closes it.
 */
export function VideoViewer({ start, episodes, onClose }: { start: ViewerVideo; episodes?: ViewerVideo[]; onClose: () => void }) {
  const [videos, setVideos] = useState<ViewerVideo[]>(episodes ?? [start]);
  const [index, setIndex] = useState(() => Math.max(0, videos.findIndex((video) => video.id === start.id)));
  const [more, setMore] = useState(!episodes);
  const [muted, setMuted] = useGlobalMute();
  const loading = useRef(false);
  const list = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (loading.current || !more) return;
    loading.current = true;
    const oldest = videos[videos.length - 1].created_at;
    const { data, error } = await queryFeed().eq("media_type", "video").not("video_url", "is", null).is("repost_of", null)
      .lt("created_at", oldest).order("created_at", { ascending: false }).limit(PAGE);
    loading.current = false;
    if (error) { console.error("[videos] Could not load more videos", error); setMore(false); return; }
    const found = normalizePosts(data).filter((post) => post.video_url && !videos.some((seen) => seen.id === post.id));
    setVideos((now) => [...now, ...found]);
    if ((data?.length ?? 0) < PAGE) setMore(false);
  }, [more, videos]);

  useEffect(() => { if (index >= videos.length - 3) void loadMore(); }, [index, videos.length, loadMore]);

  // Start at the episode that was tapped.
  useLayoutEffect(() => { if (index && list.current) list.current.scrollTop = index * list.current.clientHeight; }, []);
  const next = () => list.current?.scrollBy({ top: list.current.clientHeight, behavior: "smooth" });

  // The one that fills the screen is the one that plays.
  const onScroll = () => {
    const box = list.current;
    if (box) setIndex(Math.round(box.scrollTop / Math.max(1, box.clientHeight)));
  };

  // Back button and Escape close it, without leaving the page underneath.
  useEffect(() => {
    window.history.pushState({ videoViewer: true }, "");
    const back = () => onClose();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) window.history.back(); };
    window.addEventListener("popstate", back);
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", back);
      window.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={tr("Videos")} className="fixed inset-0 z-[80] bg-black">
      <div ref={list} onScroll={onScroll} className="h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none]">
        {videos.map((post, i) => <Slide key={post.id} post={post} active={i === index} near={IS_LITE ? i === index : Math.abs(i - index) <= 1} muted={muted} onMute={() => setMuted(!muted)} onSound={() => setMuted(false)}
          onEnded={episodes && i < videos.length - 1 ? next : undefined} />)}
        {!more && !episodes && videos.length > 1 && <p className="flex h-24 items-center justify-center text-sm text-white/60">{tr("You've seen the newest videos")}</p>}
      </div>
      <button type="button" onClick={() => window.history.back()} aria-label={tr("Close")}
        className="absolute start-4 top-[calc(1rem+env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white">
        <X className="h-5 w-5" />
      </button>
    </div>,
    document.body,
  );
}
