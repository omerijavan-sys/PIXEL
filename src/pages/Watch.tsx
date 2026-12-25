import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Maximize2, Play, Volume2, VolumeX, X } from "lucide-react";
import { useAutoLoad } from "@/lib/lite";
import { PageLayout, Empty } from "@/components/PageLayout";
import { ProtectedVideo } from "@/components/ProtectedMedia";
import { Card } from "@/components/ui/card";
import { useGlobalMute } from "@/hooks/useGlobalMute";
import { db } from "@/lib/db";
import { DubControls } from "@/components/DubControls";
import { tr } from "@/lib/i18n";

interface Clip { id: string; video_url: string; caption: string | null; user_id: string; kind: "post" | "reel"; created_at: string; profiles: { username: string } | null }

/** The clip playing in the feed, so only one plays at a time. */
let current: HTMLVideoElement | null = null;

/** Plays while at least 60% of it is on screen, paused otherwise. */
function useAutoplay(ref: React.RefObject<HTMLVideoElement>, enabled: boolean) {
  useEffect(() => {
    const video = ref.current;
    if (!video || !enabled) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          if (current && current !== video) current.pause();
          current = video;
          video.play().catch(() => undefined);
        } else {
          video.pause();
          if (current === video) current = null;
        }
      },
      { threshold: [0, 0.6, 1] },
    );
    observer.observe(video);
    return () => { observer.disconnect(); video.pause(); if (current === video) current = null; };
  }, [ref, enabled]);
}

function ClipCard({ clip, paused, onOpen }: { clip: Clip; paused: boolean; onOpen: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useGlobalMute();
  // Lite with autoplay off: nothing downloads until the clip is opened.
  const auto = useAutoLoad("videos");
  useAutoplay(ref, !paused && auto);
  return (
    <Card className="overflow-hidden">
      <div className="relative">
        <button type="button" onClick={onOpen} className="block w-full" aria-label={tr("View full screen")}>
          <ProtectedVideo ref={ref} src={clip.video_url} bucket={clip.kind === "reel" ? "reels" : "posts"} muted={muted} loop playsInline
            preload={auto ? "metadata" : "none"} className={`max-h-[70vh] w-full bg-black object-contain ${auto ? "" : "aspect-video"}`} />
          {!auto && <span className="pointer-events-none absolute inset-0 flex items-center justify-center"><span className="rounded-full bg-white/15 p-4 text-white"><Play className="h-8 w-8" /></span></span>}
          <span className="pointer-events-none absolute end-3 top-3 rounded-full bg-black/60 p-2 text-white"><Maximize2 className="h-4 w-4" /></span>
        </button>
        <button type="button" onClick={() => setMuted(!muted)} aria-label={muted ? tr("Unmute") : tr("Mute")}
          className="absolute bottom-3 end-3 rounded-full bg-black/60 p-2 text-white">
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>
      <ClipInfo clip={clip} />
    </Card>
  );
}

const ClipInfo = ({ clip, className = "p-3 text-sm" }: { clip: Clip; className?: string }) => (
  <div className={className}>
    <Link to={`/profile/${clip.user_id}`} className="font-semibold hover:underline">{clip.profiles?.username ?? tr("someone")}</Link>
    {clip.caption && <span className="ms-2 opacity-80">{clip.caption}</span>}
  </div>
);

/** Full-screen player: sound on, native controls. */
function FullScreenClip({ clip, onClose }: { clip: Clip; onClose: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={tr("Video")} className="fixed inset-0 z-[100] flex flex-col bg-black text-white">
      <button type="button" onClick={onClose} aria-label={tr("Close")} className="absolute end-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 rounded-full bg-black/60 p-2">
        <X className="h-6 w-6" />
      </button>
      <ProtectedVideo ref={ref} src={clip.video_url} bucket={clip.kind === "reel" ? "reels" : "posts"} autoPlay controls loop playsInline
        onLoadedData={(e) => { e.currentTarget.muted = false; e.currentTarget.play().catch(() => { if (ref.current) { ref.current.muted = true; void ref.current.play(); } }); }}
        className="min-h-0 w-full flex-1 object-contain" />
      <DubControls videoRef={ref} kind={clip.kind} id={clip.id} active muted={false} onSound={() => { if (ref.current) ref.current.muted = false; }}
        buttonClass="absolute end-16 top-[max(0.75rem,env(safe-area-inset-top))] z-10" wordsClass="absolute inset-x-0 bottom-40 z-10" />
      <ClipInfo clip={clip} className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm" />
    </div>
  );
}

/** A single feed of every video on PIXEL, newest first. */
export default function Watch() {
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [open, setOpen] = useState<Clip | null>(null);
  useEffect(() => {
    void (async () => {
      const [{ data: posts }, { data: reels }] = await Promise.all([
        db.from("posts").select("id, video_url, caption, user_id, created_at, profiles:user_id (username)").eq("media_type", "video").not("video_url", "is", null).order("created_at", { ascending: false }).limit(30),
        db.from("reels").select("id, video_url, caption, user_id, created_at, profiles:user_id (username)").order("created_at", { ascending: false }).limit(30),
      ]);
      const all = [
        ...((posts ?? []) as unknown as Omit<Clip, "kind">[]).map((c) => ({ ...c, kind: "post" as const })),
        ...((reels ?? []) as unknown as Omit<Clip, "kind">[]).map((c) => ({ ...c, kind: "reel" as const })),
      ].filter((c) => c.video_url).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      setClips(all);
    })();
  }, []);
  return (
    <PageLayout title={tr("Watch")} subtitle={tr("Videos and reels from across PIXEL")}>
      {clips?.length === 0 && <Empty>{tr("No videos yet.")}</Empty>}
      {clips?.map((c) => <ClipCard key={`${c.kind}-${c.id}`} clip={c} paused={open !== null} onOpen={() => setOpen(c)} />)}
      {open && <FullScreenClip clip={open} onClose={() => setOpen(null)} />}
    </PageLayout>
  );
}
