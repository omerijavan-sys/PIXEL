import { deleteMyContent } from "@/lib/delete-content";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatDistanceToNowStrict } from "date-fns";
import { Eye, Flag, Heart, Loader2, MoreHorizontal, Pause, Play, Send, Star, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { ReportDialog } from "@/components/ReportDialog";
import { MusicPlayback } from "@/components/MusicPlayback";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import type { PostMusic } from "@/lib/music";
import { language, tr } from "@/lib/i18n";

type StoryProfile = Pick<Tables<"profiles">, "id" | "username" | "avatar_url"> & { cover_url?: string | null };
export type ViewerStory = Tables<"stories"> & { profile: StoryProfile | null };
export type ViewerGroup = { userId: string; profile: StoryProfile | null; stories: ViewerStory[] };
type Viewer = { id: string; username: string; avatar_url: string | null; viewed_at: string; emoji: string | null };
type Reply = { id: string; content: string; created_at: string; profile: StoryProfile | null };

const STORY_REACTIONS = ["❤️", "😂", "😮", "😢", "👏", "🔥"];
const PHOTO_MS = 6000;
const HOLD_MS = 200;

const short = (iso: string) => {
  const ago = formatDistanceToNowStrict(new Date(iso));
  return language === "en" ? ago.replace(/ seconds?/, "s").replace(/ minutes?/, "m").replace(/ hours?/, "h").replace(/ days?/, "d") : ago;
};

/**
 * Full-screen story viewer: progress bars, tap left/right to go back/forward, hold to pause,
 * swipe down to close, sound toggle, reactions and replies, and for your own stories who saw them.
 */
export function StoryViewer({ group, index, userId, paused: externalPause = false, onNext, onPrevious, onClose, onSeen, onHighlight, onDeleted }: {
  group: ViewerGroup;
  index: number;
  userId: string | null;
  paused?: boolean;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
  onSeen: (storyId: string) => void;
  onHighlight: () => void;
  onDeleted: (storyId: string) => void;
}) {
  const story = group.stories[index];
  const isOwn = !!userId && story?.user_id === userId;
  const music = (story as unknown as { music?: PostMusic | null })?.music ?? null;

  const [holding, setHolding] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [muted, setMuted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const paused = holding || userPaused || typing || sheet || menu || reporting || hidden || externalPause || !loaded;

  // Progress: photos run on a clock that stops while paused; videos follow their own time.
  const [progress, setProgress] = useState(0);
  const elapsed = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => { elapsed.current = 0; setProgress(0); setLoaded(false); setMenu(false); }, [story?.id]);
  useEffect(() => {
    if (!story) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (story.media_type === "video") {
        const v = videoRef.current;
        if (v && v.duration) setProgress(v.currentTime / v.duration);
      } else if (!paused) {
        elapsed.current += dt;
        setProgress(Math.min(1, elapsed.current / PHOTO_MS));
        if (elapsed.current >= PHOTO_MS) { onNext(); return; }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [story, paused, onNext]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.pause();
    else v.play().catch(() => { v.muted = true; setMuted(true); void v.play().catch(() => undefined); });
  }, [paused, story?.id]);
  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Seen: record a view of someone else's story.
  useEffect(() => {
    if (!story || !userId || isOwn) return;
    onSeen(story.id);
    void supabase.from("story_views")
      .upsert({ story_id: story.id, viewer_id: userId }, { onConflict: "story_id,viewer_id", ignoreDuplicates: true })
      .then(({ error }) => { if (error) console.error("[stories] Could not record view", error); });
  }, [story, userId, isOwn, onSeen]);

  // Your reaction to this story, if any.
  const [myReaction, setMyReaction] = useState<string | null>(null);
  useEffect(() => {
    setMyReaction(null);
    if (!story || !userId || isOwn) return;
    let active = true;
    void supabase.from("story_reactions").select("emoji").eq("story_id", story.id).eq("user_id", userId).maybeSingle()
      .then(({ data }) => { if (active) setMyReaction(data?.emoji ?? null); });
    return () => { active = false; };
  }, [story, userId, isOwn]);

  // Owner: who saw it, with their reactions, and the replies.
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const loadViewers = useCallback(async () => {
    if (!story || !isOwn) return;
    const [{ data: views }, { data: reactions }, { data: replyRows }] = await Promise.all([
      supabase.from("story_views").select("viewer_id, viewed_at").eq("story_id", story.id).order("viewed_at", { ascending: false }),
      supabase.from("story_reactions").select("user_id, emoji").eq("story_id", story.id),
      supabase.from("story_replies").select("id, sender_id, content, created_at").eq("story_id", story.id).order("created_at", { ascending: false }),
    ]);
    const ids = [...new Set([...(views ?? []).map((v) => v.viewer_id), ...(replyRows ?? []).map((r) => r.sender_id)])];
    const { data: profiles } = ids.length ? await supabase.from("profiles").select("id, username, avatar_url").in("id", ids) : { data: [] };
    const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
    const emoji = new Map((reactions ?? []).map((r) => [r.user_id, r.emoji]));
    setViewers((views ?? []).map((v) => ({
      id: v.viewer_id, username: byId.get(v.viewer_id)?.username ?? tr("PIXEL user"), avatar_url: byId.get(v.viewer_id)?.avatar_url ?? null,
      viewed_at: v.viewed_at, emoji: emoji.get(v.viewer_id) ?? null,
    })));
    setReplies((replyRows ?? []).map((r) => ({ id: r.id, content: r.content, created_at: r.created_at, profile: byId.get(r.sender_id) ?? null })));
  }, [story, isOwn]);
  useEffect(() => { setViewers(null); setReplies([]); void loadViewers(); }, [loadViewers]);

  // Reactions fly up from the bar.
  const [bursts, setBursts] = useState<{ id: number; emoji: string; left: number }[]>([]);
  const react = async (emoji: string) => {
    if (!story || !userId || isOwn) return;
    const id = Date.now();
    setBursts((b) => [...b, ...[0, 1, 2, 3, 4].map((i) => ({ id: id + i, emoji, left: 15 + Math.random() * 70 }))]);
    window.setTimeout(() => setBursts((b) => b.filter((x) => x.id < id || x.id > id + 4)), 1600);
    if (myReaction === emoji) return;
    setMyReaction(emoji);
    const { error } = await supabase.from("story_reactions").upsert({ story_id: story.id, user_id: userId, emoji }, { onConflict: "story_id,user_id" });
    if (error) { console.error("[stories] Could not send reaction", error); toast.error(tr("Could not send reaction.")); setMyReaction(null); return; }
    void supabase.from("notifications").insert({ user_id: story.user_id, from_user_id: userId, type: "story_reaction", title: "New story reaction", body: emoji });
  };

  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const sendReply = async (e: FormEvent) => {
    e.preventDefault();
    const content = reply.trim();
    if (!story || !userId || !content || sending) return;
    setSending(true);
    const { error } = await supabase.from("story_replies").insert({ story_id: story.id, sender_id: userId, content });
    setSending(false);
    if (error) { console.error("[stories] Could not send story reply", error); toast.error(tr("Could not send reply.")); return; }
    setReply("");
    (document.activeElement as HTMLElement | null)?.blur();
    toast.success(tr("Reply sent"));
    void supabase.from("notifications").insert({ user_id: story.user_id, from_user_id: userId, type: "story_reply", title: "New story reply", body: content.slice(0, 100) });
  };

  const remove = async () => {
    if (!story || !isOwn || !window.confirm(tr("Delete this story?"))) return;
    try {
      await deleteMyContent("story", story.id);
    } catch (error) {
      console.error("[stories] Could not delete the story", error);
      toast.error(tr("Could not delete the story."));
      return;
    }
    toast.success(tr("Story deleted"));
    onDeleted(story.id);
  };

  // Gestures: tap left third = back, elsewhere = forward, hold = pause, swipe down = close.
  const press = useRef<{ x: number; y: number; t: number; timer: number } | null>(null);
  const [dragY, setDragY] = useState(0);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const timer = window.setTimeout(() => setHolding(true), HOLD_MS);
    press.current = { x: e.clientX, y: e.clientY, t: Date.now(), timer };
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p) return;
    const dy = e.clientY - p.y;
    if (dy > 10 && Math.abs(dy) > Math.abs(e.clientX - p.x)) { window.clearTimeout(p.timer); setHolding(true); setDragY(dy); }
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    window.clearTimeout(p.timer);
    const wasHold = Date.now() - p.t >= HOLD_MS;
    setHolding(false);
    if (dragY > 100) { setDragY(0); onClose(); return; }
    setDragY(0);
    if (wasHold || Math.abs(e.clientY - p.y) > 10) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width * 0.3) onPrevious(); else onNext();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing || sheet || reporting) return;
      if (e.key === "ArrowRight") onNext();
      else if (e.key === "ArrowLeft") onPrevious();
      else if (e.key === "Escape") onClose();
      else if (e.key === " ") { e.preventDefault(); setUserPaused((p) => !p); }
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [typing, sheet, reporting, onNext, onPrevious, onClose]);

  // Silence everything behind the viewer (feed videos, reels, other songs) so sounds never mix.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const silence = () => {
      document.querySelectorAll("video, audio").forEach((el) => {
        if (rootRef.current?.contains(el)) return;
        const media = el as HTMLMediaElement;
        if (!media.paused) media.pause();
      });
      window.dispatchEvent(new CustomEvent("pixel:silence"));
    };
    silence();
    const timer = window.setInterval(silence, 400);
    return () => window.clearInterval(timer);
  }, []);

  if (!story) return null;
  const chrome = holding ? "opacity-0" : "opacity-100";
  const hasSound = story.media_type === "video" || !!music;

  return createPortal(
    <div ref={rootRef} data-story-viewer role="dialog" aria-modal="true" aria-label={tr("{username}'s story", { username: group.profile?.username ?? tr("PIXEL user") })}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black text-white">
      <div className="relative h-full w-full overflow-hidden bg-black transition-transform sm:h-[min(92vh,860px)] sm:w-auto sm:aspect-[9/16] sm:rounded-2xl"
        style={{ transform: dragY ? `translateY(${dragY}px) scale(${1 - Math.min(dragY, 300) / 1500})` : undefined }}>
        {group.profile?.cover_url && <img src={group.profile.cover_url} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-60 blur-sm" />}
        {/* Media + gesture layer */}
        <div className="absolute inset-0 touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          onPointerCancel={() => { if (press.current) window.clearTimeout(press.current.timer); press.current = null; setHolding(false); setDragY(0); }}
          onContextMenu={(e) => e.preventDefault()}>
          {story.media_type === "video" && story.video_url ? (
            <ProtectedVideo key={story.id} ref={videoRef} src={story.video_url} bucket="posts" playsInline muted={muted}
              className="pointer-events-none h-full w-full object-contain" onLoadedData={() => setLoaded(true)} onEnded={onNext} />
          ) : (
            <ProtectedImage key={story.id} src={story.image_url} bucket="posts" alt={story.caption || tr("Story")} draggable={false}
              className="pointer-events-none h-full w-full object-contain" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
          )}
          {!loaded && <Loader2 className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-spin text-white/70" />}
        </div>
        <div className={`pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/60 to-transparent transition-opacity ${chrome}`} />
        <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent transition-opacity ${chrome}`} />

        {/* Top: progress, who, controls */}
        <div className={`absolute inset-x-0 top-0 z-10 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] transition-opacity ${chrome}`}>
          <div className="mb-2.5 flex gap-1">
            {group.stories.map((s, i) => (
              <div key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
                <div className="h-full rounded-full bg-white" style={{ width: `${(i < index ? 1 : i === index ? progress : 0) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Avatar className="h-9 w-9 ring-2 ring-white/20"><AvatarImage src={group.profile?.avatar_url ?? undefined} /><AvatarFallback>{group.profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                {isOwn ? tr("Your story") : group.profile?.username ?? tr("PIXEL user")}
                <span className="font-normal text-white/70">{short(story.created_at)}</span>
                {story.audience === "close_friends" && <span className="flex items-center gap-0.5 rounded-full bg-green-500 px-1.5 text-[10px] font-semibold"><Star className="h-2.5 w-2.5 fill-current" /> {tr("Close friends")}</span>}
              </p>
              {music && <div className="mt-0.5"><MusicPlayback music={music} play={!paused && !muted} className="!bg-transparent !p-0" /></div>}
            </div>
            <button type="button" aria-label={userPaused ? tr("Play") : tr("Pause")} onClick={() => setUserPaused((p) => !p)} className="rounded-full p-2 hover:bg-white/15">
              {userPaused ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5 fill-current" />}
            </button>
            {hasSound && (
              <button type="button" aria-label={muted ? tr("Unmute") : tr("Mute")} onClick={() => setMuted((m) => !m)} className="rounded-full p-2 hover:bg-white/15">
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            )}
            {isOwn && (
              <div className="relative">
                <button type="button" aria-label={tr("More")} onClick={() => setMenu((m) => !m)} className="rounded-full p-2 hover:bg-white/15"><MoreHorizontal className="h-5 w-5" /></button>
                {menu && (
                  <div className="absolute end-0 top-10 w-48 overflow-hidden rounded-xl bg-zinc-900 text-sm shadow-xl">
                    <button type="button" className="flex w-full items-center gap-2 px-4 py-3 hover:bg-white/10" onClick={() => { setMenu(false); onHighlight(); }}><Heart className="h-4 w-4" /> {tr("Add to highlight")}</button>
                    <button type="button" className="flex w-full items-center gap-2 px-4 py-3 text-red-400 hover:bg-white/10" onClick={() => { setMenu(false); void remove(); }}><Trash2 className="h-4 w-4" /> {tr("Delete story")}</button>
                  </div>
                )}
              </div>
            )}
            {userId && !isOwn && (
              <button type="button" aria-label={tr("Report story")} onClick={() => setReporting(true)} className="rounded-full p-2 hover:bg-white/15"><Flag className="h-5 w-5" /></button>
            )}
            <button type="button" aria-label={tr("Close story")} onClick={onClose} className="rounded-full p-2 hover:bg-white/15"><X className="h-6 w-6" /></button>
          </div>
        </div>

        {story.caption && (
          <p className={`pointer-events-none absolute inset-x-6 bottom-28 z-10 text-center text-base font-medium drop-shadow-lg transition-opacity ${chrome}`}>{story.caption}</p>
        )}

        <ReportDialog type="story" id={story.id} open={reporting} onOpenChange={setReporting} />

        {/* Reactions flying up */}
        {bursts.map((b) => (
          <span key={b.id} className="pointer-events-none absolute bottom-24 z-20 animate-story-burst text-4xl" style={{ left: `${b.left}%` }}>{b.emoji}</span>
        ))}

        {/* Bottom: reply + reactions, or who saw it */}
        <div className={`absolute inset-x-0 bottom-0 z-10 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity ${chrome}`}>
          {isOwn ? (
            <button type="button" onClick={() => setSheet(true)} className="flex items-center gap-2 rounded-full bg-black/40 px-3 py-2 text-sm font-medium backdrop-blur">
              <Eye className="h-4 w-4" />
              {viewers === null ? tr("Seen by …") : viewers.length ? tr("Seen by {count}", { count: viewers.length }) : tr("No views yet")}
              <span className="flex -space-x-2 rtl:space-x-reverse">
                {(viewers ?? []).slice(0, 3).map((v) => (
                  <Avatar key={v.id} className="h-6 w-6 border-2 border-black"><AvatarImage src={v.avatar_url ?? undefined} /><AvatarFallback className="text-[10px]">{v.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                ))}
              </span>
              {replies.length > 0 && <span className="text-white/70">{replies.length === 1 ? tr("· {count} reply", { count: replies.length }) : tr("· {count} replies", { count: replies.length })}</span>}
            </button>
          ) : userId ? (
            <div className="space-y-2">
              <div className="flex justify-center gap-2">
                {STORY_REACTIONS.map((emoji) => (
                  <button key={emoji} type="button" aria-label={tr("React {emoji}", { emoji })} aria-pressed={myReaction === emoji} onClick={() => void react(emoji)}
                    className={`rounded-full p-1.5 text-2xl transition-transform active:scale-125 ${myReaction === emoji ? "scale-110 bg-white/25" : "bg-black/30"}`}>{emoji}</button>
                ))}
              </div>
              <form onSubmit={sendReply} className="flex items-center gap-2">
                <input value={reply} onChange={(e) => setReply(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} maxLength={500}
                  placeholder={tr("Reply to {username}…", { username: group.profile?.username ?? tr("story") })} aria-label={tr("Reply to story")}
                  className="h-11 min-w-0 flex-1 rounded-full border border-white/50 bg-black/30 px-4 text-sm text-white outline-none placeholder:text-white/70 focus:border-white" />
                {reply.trim() ? (
                  <button type="submit" aria-label={tr("Send reply")} disabled={sending} className="rounded-full p-2">{sending ? <Loader2 className="h-6 w-6 animate-spin" /> : <Send className="h-6 w-6" />}</button>
                ) : (
                  <button type="button" aria-label={tr("Like story")} onClick={() => void react("❤️")} className="rounded-full p-2">
                    <Heart className={`h-7 w-7 ${myReaction === "❤️" ? "fill-red-500 text-red-500" : ""}`} />
                  </button>
                )}
              </form>
            </div>
          ) : null}
        </div>

        {paused && userPaused && !holding && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 p-4"><Pause className="h-8 w-8 fill-current" /></div>
        )}
      </div>

      {isOwn && (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent side="bottom" className="max-h-[70vh] overflow-y-auto rounded-t-2xl">
            <SheetHeader className="text-start"><SheetTitle className="flex items-center gap-2"><Eye className="h-5 w-5" /> {viewers?.length === 1 ? tr("{count} viewer", { count: viewers?.length ?? 0 }) : tr("{count} viewers", { count: viewers?.length ?? 0 })}</SheetTitle></SheetHeader>
            <div className="mt-3 space-y-1">
              {(viewers ?? []).map((v) => (
                <div key={v.id} className="flex items-center gap-3 rounded-lg p-2">
                  <Avatar className="h-10 w-10"><AvatarImage src={v.avatar_url ?? undefined} /><AvatarFallback>{v.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{v.username}</p><p className="text-xs text-muted-foreground">{language === "en" ? `${short(v.viewed_at)} ago` : formatDistanceToNowStrict(new Date(v.viewed_at), { addSuffix: true })}</p></div>
                  {v.emoji && <span className="text-2xl">{v.emoji}</span>}
                </div>
              ))}
              {viewers && !viewers.length && <p className="py-6 text-center text-sm text-muted-foreground">{tr("Nobody has seen this story yet.")}</p>}
            </div>
            {replies.length > 0 && (
              <>
                <p className="mt-4 text-sm font-semibold">{tr("Replies")}</p>
                <div className="mt-1 space-y-2">
                  {replies.map((r) => (
                    <div key={r.id} className="flex items-start gap-3 rounded-lg p-2">
                      <Avatar className="h-8 w-8"><AvatarImage src={r.profile?.avatar_url ?? undefined} /><AvatarFallback>{r.profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
                      <div className="min-w-0 flex-1"><p className="text-sm"><span className="font-semibold">{r.profile?.username ?? tr("PIXEL user")}</span> <span className="text-xs text-muted-foreground">{short(r.created_at)}</span></p><p className="text-sm">{r.content}</p></div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </SheetContent>
        </Sheet>
      )}
    </div>,
    document.body,
  );
}
