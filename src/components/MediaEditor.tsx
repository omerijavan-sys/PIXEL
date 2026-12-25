import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft, Check, Crop, Loader2, Music, Pencil, RotateCw, Scissors, SlidersHorizontal, Smile, Sparkles, Trash2, Type, Undo2, Volume2, VolumeX, X,
} from "lucide-react";
import { toast } from "sonner";
import { Slider } from "@/components/ui/slider";
import { MusicSearchDialog, MusicTrimDialog, SpotifyMark } from "@/components/MusicPicker";
import { MusicPlayback } from "@/components/MusicPlayback";
import type { PostMusic } from "@/lib/music";
import {
  ASPECTS, FILTERS, NO_EDITS, STICKER_SIZE, TEXT_SIZE, canRenderVideo, contrastOn, drawFrame, drawStrokes, hasEdits,
  loadImage, outputSize, renderPhoto, renderVideo, type Edits, type Overlay, type TextItem,
} from "@/lib/media-edit";
import { tr } from "@/lib/i18n";

type Tool = "text" | "stickers" | "draw" | "filters" | "adjust" | "crop" | "trim";
export interface EditorResult { file: File; edited: boolean; edits: Edits }

const COLORS = ["#ffffff", "#000000", "#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#0a84ff", "#af52de", "#ff2d55"];
const EMOJIS = ["😀", "😂", "🥰", "😍", "😎", "🤩", "🥳", "😭", "😡", "🤯", "🙏", "👏", "🔥", "💯", "❤️", "💜", "💙", "💚", "✨", "⭐", "🌟", "🎉", "🎂", "🎁",
  "👍", "👌", "✌️", "💪", "👀", "🙌", "🌈", "☀️", "🌙", "⚡", "🌸", "🌻", "🍕", "🍔", "☕", "🍾", "⚽", "🏀", "🎵", "🎧", "📍", "💸", "🚀", "🇰🇪"];
const newId = () => Math.random().toString(36).slice(2, 10);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Full-screen photo/video editor: crop and rotate, filters, adjustments, text, stickers, drawing,
 * and for video trim and sound. Music is chosen here too but kept beside the file, not mixed into it.
 */
export function MediaEditor({ file, kind, music, onMusic, hd, initial, onDone, onCancel }: {
  file: File;
  kind: "image" | "video";
  music?: PostMusic | null;
  onMusic?: (m: PostMusic | null) => void;
  hd?: boolean;
  initial?: Edits;
  onDone: (r: EditorResult) => void;
  onCancel: () => void;
}) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [edits, setEdits] = useState<Edits>(initial ?? NO_EDITS);
  const patch = useCallback((p: Partial<Edits>) => setEdits((e) => ({ ...e, ...p })), []);
  const [tool, setTool] = useState<Tool | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ id?: string; text: string; color: string; bg: boolean } | null>(null);
  const [drawColor, setDrawColor] = useState(COLORS[2]);
  const [drawSize, setDrawSize] = useState(0.012);
  const [musicOpen, setMusicOpen] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  // Source media.
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<{ w: number; h: number; duration: number } | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "image") return;
    let active = true;
    loadImage(url).then((img) => { if (active) { imgRef.current = img; setSrc({ w: img.naturalWidth, h: img.naturalHeight, duration: 0 }); } })
      .catch(() => toast.error(tr("Could not open this photo")));
    return () => { active = false; };
  }, [url, kind]);

  // Stage: the largest box with the output's shape that fits the free space.
  const areaRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ratio = src ? outputSize(src.w, src.h, edits, {}).ratio : 1;
  const stage = area.w && area.h ? (area.w / area.h > ratio ? { w: area.h * ratio, h: area.h } : { w: area.w, h: area.w / ratio }) : { w: 0, h: 0 };

  // Base picture on a canvas, through the same drawFrame the export uses.
  const baseRef = useRef<HTMLCanvasElement>(null);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const paint = useCallback(() => {
    const canvas = baseRef.current;
    const media = kind === "image" ? imgRef.current : videoRef.current;
    if (!canvas || !media || !src) return;
    const ctx = canvas.getContext("2d");
    if (ctx) drawFrame(ctx, media, src.w, src.h, editsRef.current, canvas.width, canvas.height, false);
  }, [kind, src]);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  useEffect(() => {
    const c = baseRef.current;
    if (!c || !stage.w) return;
    c.width = Math.round(stage.w * dpr); c.height = Math.round(stage.h * dpr);
    paint();
  }, [stage.w, stage.h, dpr, paint]);
  useEffect(() => { paint(); }, [edits.aspect, edits.rotation, edits.filter, edits.brightness, edits.contrast, edits.saturation, edits.warmth, paint]);

  // Video: loop the trimmed range and repaint every frame.
  useEffect(() => {
    if (kind !== "video" || !src) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        const e = editsRef.current;
        const end = e.trimEnd ?? src.duration;
        if (v.currentTime >= end - 0.05 || v.currentTime < e.trimStart - 0.3) v.currentTime = e.trimStart;
        paint();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [kind, src, paint]);
  useEffect(() => { if (videoRef.current) videoRef.current.muted = edits.muted; }, [edits.muted]);

  // Filter thumbnails come from one small frame.
  useEffect(() => {
    if (!src || thumb) return;
    const media = kind === "image" ? imgRef.current : videoRef.current;
    if (!media) return;
    const c = document.createElement("canvas");
    c.width = 96; c.height = 96;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    drawFrame(ctx, media, src.w, src.h, { ...NO_EDITS, aspect: "1:1" }, 96, 96, false);
    try { setThumb(c.toDataURL("image/jpeg", 0.7)); } catch { /* tainted */ }
  }, [src, thumb, kind]);

  // Drawing layer.
  const inkRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = inkRef.current;
    if (!c || !stage.w) return;
    c.width = Math.round(stage.w * dpr); c.height = Math.round(stage.h * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    drawStrokes(ctx, edits.strokes, c.width, c.height);
  }, [edits.strokes, stage.w, stage.h, dpr]);
  const drawing = useRef(false);
  const pointAt = (ev: React.PointerEvent, el: HTMLElement): [number, number] => {
    const r = el.getBoundingClientRect();
    return [clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)];
  };
  const inkDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    drawing.current = true;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const p = pointAt(ev, ev.currentTarget);
    setEdits((e) => ({ ...e, strokes: [...e.strokes, { color: drawColor, width: drawSize, points: [p] }] }));
  };
  const inkMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = pointAt(ev, ev.currentTarget);
    setEdits((e) => {
      const strokes = e.strokes.slice();
      const last = strokes[strokes.length - 1];
      strokes[strokes.length - 1] = { ...last, points: [...last.points, p] };
      return { ...e, strokes };
    });
  };

  // Text and stickers: drag to move, tap text to edit.
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const itemDown = (ev: React.PointerEvent<HTMLDivElement>, o: Overlay) => {
    ev.stopPropagation();
    const el = stageRef.current;
    if (!el) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const [px, py] = pointAt(ev, el);
    drag.current = { id: o.id, dx: o.x - px, dy: o.y - py, moved: false };
    setSelected(o.id);
  };
  const itemMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current, el = stageRef.current;
    if (!d || !el) return;
    const [px, py] = pointAt(ev, el);
    d.moved = true;
    setEdits((e) => ({ ...e, overlays: e.overlays.map((o) => (o.id === d.id ? { ...o, x: clamp(px + d.dx, 0, 1), y: clamp(py + d.dy, 0, 1) } : o)) }));
  };
  const itemUp = (o: Overlay) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && o.kind === "text") setDraft({ id: o.id, text: o.text, color: o.color, bg: o.bg });
  };
  const selectedItem = edits.overlays.find((o) => o.id === selected) ?? null;
  const updateSelected = (p: Partial<Overlay>) => setEdits((e) => ({ ...e, overlays: e.overlays.map((o) => (o.id === selected ? ({ ...o, ...p } as Overlay) : o)) }));

  const saveDraft = () => {
    if (!draft) return;
    const text = draft.text.trim();
    setEdits((e) => {
      if (draft.id) {
        return { ...e, overlays: text ? e.overlays.map((o) => (o.id === draft.id ? { ...(o as TextItem), text, color: draft.color, bg: draft.bg } : o)) : e.overlays.filter((o) => o.id !== draft.id) };
      }
      if (!text) return e;
      return { ...e, overlays: [...e.overlays, { id: newId(), kind: "text", text, color: draft.color, bg: draft.bg, x: 0.5, y: 0.4, scale: 1 }] };
    });
    setDraft(null);
    setTool(null);
  };

  const addSticker = (emoji: string) => {
    const id = newId();
    setEdits((e) => ({ ...e, overlays: [...e.overlays, { id, kind: "sticker", emoji, x: 0.5, y: 0.5, scale: 1 }] }));
    setSelected(id);
    setTool(null);
  };

  const close = () => { if (busy === null) onCancel(); };
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, []);

  const finish = async () => {
    if (busy !== null) return;
    const changed = hasEdits(edits, src?.duration);
    if (!changed) return onDone({ file, edited: false, edits });
    try {
      setBusy(0);
      if (kind === "image") {
        const blob = await renderPhoto(file, edits);
        onDone({ file: new File([blob], "photo.jpg", { type: "image/jpeg" }), edited: true, edits });
      } else {
        if (!canRenderVideo()) {
          toast.error(tr("This device can't apply video edits, so the original video will be posted."));
          return onDone({ file, edited: false, edits });
        }
        videoRef.current?.pause();
        const out = await renderVideo(file, edits, { hd, onProgress: (f) => setBusy(f) });
        onDone({ file: new File([out.file], `video.${out.ext}`, { type: out.contentType }), edited: true, edits });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Could not apply your edits"));
      setBusy(null);
      void videoRef.current?.play().catch(() => undefined);
    }
  };

  const rail: { key: Tool | "music" | "sound"; label: string; icon: typeof Type; video?: boolean }[] = [
    { key: "text", label: tr("Text"), icon: Type },
    { key: "stickers", label: tr("Stickers"), icon: Smile },
    { key: "draw", label: tr("Draw"), icon: Pencil },
    { key: "music", label: tr("Music"), icon: Music },
    { key: "filters", label: tr("Filters"), icon: Sparkles },
    { key: "adjust", label: tr("Adjust"), icon: SlidersHorizontal },
    { key: "crop", label: tr("Crop"), icon: Crop },
    { key: "trim", label: tr("Trim"), icon: Scissors, video: true },
    { key: "sound", label: edits.muted ? tr("Sound off") : tr("Sound on"), icon: edits.muted ? VolumeX : Volume2, video: true },
  ];
  const onRail = (key: (typeof rail)[number]["key"]) => {
    setSelected(null);
    if (key === "music") return setMusicOpen(true);
    if (key === "sound") return patch({ muted: !edits.muted });
    if (key === "text") setDraft({ text: "", color: "#ffffff", bg: false });
    setTool(key);
  };
  const toolTitle: Record<Tool, string> = { text: tr("Text"), stickers: tr("Stickers"), draw: tr("Draw"), filters: tr("Filters"), adjust: tr("Adjust"), crop: tr("Crop"), trim: tr("Trim") };
  const duration = src?.duration ?? 0;
  const trimEnd = edits.trimEnd ?? duration;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={kind === "video" ? tr("Edit video") : tr("Edit photo")} className="fixed inset-0 z-50 flex select-none flex-col bg-black text-white">
      {/* Top bar */}
      <div className="flex items-center justify-between px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        {tool ? (
          <button type="button" onClick={() => { if (tool === "text") setDraft(null); setTool(null); }} aria-label={tr("Back")} className="rounded-full p-2 hover:bg-white/10"><ArrowLeft className="h-6 w-6" /></button>
        ) : (
          <button type="button" onClick={close} aria-label={tr("Discard edits")} className="rounded-full p-2 hover:bg-white/10"><X className="h-6 w-6" /></button>
        )}
        <span className="text-base font-semibold">{tool ? toolTitle[tool] : kind === "video" ? tr("Edit video") : tr("Edit photo")}</span>
        {tool && tool !== "text" ? (
          <button type="button" onClick={() => setTool(null)} className="rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold">{tr("Done")}</button>
        ) : tool === "text" ? (
          <button type="button" onClick={saveDraft} className="rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold">{tr("Done")}</button>
        ) : (
          <button type="button" onClick={() => void finish()} className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground">{tr("Next")}</button>
        )}
      </div>

      {/* Stage + side rail */}
      <div className="relative flex min-h-0 flex-1">
        <div ref={areaRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-2" onPointerDown={() => setSelected(null)}>
          <div ref={stageRef} className="relative overflow-hidden rounded-lg" style={{ width: stage.w, height: stage.h }}>
            <canvas ref={baseRef} className="absolute inset-0 h-full w-full" />
            <canvas ref={inkRef} className={`absolute inset-0 h-full w-full ${tool === "draw" ? "touch-none" : "pointer-events-none"}`}
              onPointerDown={tool === "draw" ? inkDown : undefined} onPointerMove={tool === "draw" ? inkMove : undefined}
              onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} />
            <div className={`absolute inset-0 ${tool === "draw" ? "pointer-events-none" : ""}`}>
              {edits.overlays.map((o) => {
                const px = stage.w * (o.kind === "text" ? TEXT_SIZE : STICKER_SIZE) * o.scale;
                const style: React.CSSProperties = { left: o.x * stage.w, top: o.y * stage.h, transform: "translate(-50%, -50%)", fontSize: px, lineHeight: 1.2 };
                if (o.kind === "text") {
                  Object.assign(style, o.bg
                    ? { background: o.color, color: contrastOn(o.color), padding: `${px * 0.175}px ${px * 0.35}px`, borderRadius: px * 0.3 }
                    : { color: o.color, textShadow: `0 0 ${px * 0.15}px rgba(0,0,0,0.55)` });
                }
                return (
                  <div key={o.id} style={style}
                    className={`absolute touch-none cursor-move whitespace-pre text-center font-bold ${selected === o.id ? "outline outline-2 outline-offset-4 outline-white/80" : ""}`}
                    onPointerDown={(ev) => itemDown(ev, o)} onPointerMove={itemMove} onPointerUp={() => itemUp(o)}>
                    {o.kind === "text" ? o.text : o.emoji}
                  </div>
                );
              })}
            </div>
            {music && (
              <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1">
                <MusicPlayback music={music} play={busy === null} />
                {music.source === "spotify" && <SpotifyMark className="h-4 w-4" />}
                <button type="button" aria-label={tr("Trim song")} onClick={() => setTrimOpen(true)} className="rounded-full bg-black/50 p-1"><Scissors className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label={tr("Remove music")} onClick={() => onMusic?.(null)} className="rounded-full bg-black/50 p-1"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>
          {kind === "video" && (
            <video ref={videoRef} src={url} className="pointer-events-none absolute h-px w-px opacity-0" playsInline loop={false} autoPlay
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setSrc({ w: v.videoWidth, h: v.videoHeight, duration: v.duration });
                v.currentTime = editsRef.current.trimStart;
                v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); });
              }} />
          )}
          {!src && <Loader2 className="absolute h-8 w-8 animate-spin text-white/70" />}
        </div>

        {!tool && (
          <div className="flex w-[4.5rem] shrink-0 flex-col items-center gap-1 overflow-y-auto py-2 pr-1">
            {rail.filter((r) => !r.video || kind === "video").map(({ key, label, icon: Icon }) => (
              <button key={key} type="button" onClick={() => onRail(key)} className="flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[11px] hover:bg-white/10">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15"><Icon className="h-5 w-5" /></span>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom panels */}
      <div className="min-h-[7.5rem] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {!tool && selectedItem && (
          <div className="flex items-center gap-3">
            <span className="text-xs text-white/70">{tr("Size")}</span>
            <Slider value={[selectedItem.scale]} min={0.4} max={3} step={0.05} onValueChange={([v]) => updateSelected({ scale: v })} className="flex-1" />
            <button type="button" onClick={() => { setEdits((e) => ({ ...e, overlays: e.overlays.filter((o) => o.id !== selected) })); setSelected(null); }}
              aria-label={tr("Delete")} className="rounded-full bg-white/15 p-2"><Trash2 className="h-4 w-4" /></button>
          </div>
        )}
        {!tool && !selectedItem && (
          <p className="text-center text-xs text-white/60">
            {edits.overlays.length ? tr("Drag text and stickers to move them. Tap one to resize it.") : tr("Pick a tool on the right.")}
          </p>
        )}

        {tool === "filters" && (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {FILTERS.map((f, i) => (
              <button key={f.name} type="button" onClick={() => patch({ filter: i })} className="flex shrink-0 flex-col items-center gap-1 text-xs">
                <span className={`block h-16 w-16 overflow-hidden rounded-lg ${edits.filter === i ? "ring-2 ring-primary ring-offset-2 ring-offset-black" : ""}`}>
                  {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" style={{ filter: f.css || "none" }} /> : <span className="block h-full w-full bg-white/10" />}
                </span>
                {f.name}
              </button>
            ))}
          </div>
        )}

        {tool === "adjust" && (
          <div className="space-y-3">
            {([["brightness", tr("Brightness"), 50, 150], ["contrast", tr("Contrast"), 50, 150], ["saturation", tr("Saturation"), 0, 200], ["warmth", tr("Warmth"), -100, 100]] as const).map(([key, label, min, max]) => (
              <label key={key} className="flex items-center gap-3 text-xs">
                <span className="w-20 text-white/80">{label}</span>
                <Slider value={[edits[key]]} min={min} max={max} step={1} onValueChange={([v]) => patch({ [key]: v } as Partial<Edits>)} className="flex-1" />
              </label>
            ))}
            <button type="button" className="text-xs text-white/70 underline" onClick={() => patch({ brightness: 100, contrast: 100, saturation: 100, warmth: 0 })}>{tr("Reset")}</button>
          </div>
        )}

        {tool === "crop" && (
          <div className="space-y-3">
            <div className="flex gap-2 overflow-x-auto">
              {ASPECTS.map((a) => (
                <button key={a.key} type="button" onClick={() => patch({ aspect: a.key })}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-sm ${edits.aspect === a.key ? "bg-white text-black" : "bg-white/15"}`}>{a.label}</button>
              ))}
            </div>
            <button type="button" onClick={() => patch({ rotation: (((edits.rotation + 90) % 360) as Edits["rotation"]) })} className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-sm">
              <RotateCw className="h-4 w-4" /> {tr("Rotate")}
            </button>
          </div>
        )}

        {tool === "trim" && duration > 0 && (
          <div className="space-y-3 text-xs">
            <label className="flex items-center gap-3"><span className="w-10">{tr("Start")}</span>
              <Slider value={[edits.trimStart]} min={0} max={duration} step={0.1}
                onValueChange={([v]) => { const s = Math.min(v, trimEnd - 0.5); patch({ trimStart: Math.max(0, s) }); if (videoRef.current) videoRef.current.currentTime = Math.max(0, s); }} className="flex-1" />
              <span className="w-10 text-right">{fmt(edits.trimStart)}</span></label>
            <label className="flex items-center gap-3"><span className="w-10">{tr("End")}</span>
              <Slider value={[trimEnd]} min={0} max={duration} step={0.1}
                onValueChange={([v]) => patch({ trimEnd: Math.min(duration, Math.max(v, edits.trimStart + 0.5)) })} className="flex-1" />
              <span className="w-10 text-right">{fmt(trimEnd)}</span></label>
            <p className="text-center text-white/60">{tr("Clip length {fmt}", { fmt: fmt(trimEnd - edits.trimStart) })}</p>
          </div>
        )}

        {tool === "draw" && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              {COLORS.map((c) => (
                <button key={c} type="button" aria-label={tr("Colour {c}", { c })} onClick={() => setDrawColor(c)} style={{ background: c }}
                  className={`h-7 w-7 shrink-0 rounded-full border-2 ${drawColor === c ? "border-white scale-110" : "border-white/30"}`} />
              ))}
              <button type="button" onClick={() => patch({ strokes: edits.strokes.slice(0, -1) })} disabled={!edits.strokes.length} aria-label={tr("Undo")}
                className="ml-auto rounded-full bg-white/15 p-2 disabled:opacity-40"><Undo2 className="h-4 w-4" /></button>
            </div>
            <label className="flex items-center gap-3 text-xs"><span>{tr("Brush")}</span>
              <Slider value={[drawSize]} min={0.004} max={0.04} step={0.002} onValueChange={([v]) => setDrawSize(v)} className="flex-1" /></label>
          </div>
        )}

        {tool === "stickers" && (
          <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto text-3xl">
            {EMOJIS.map((e) => <button key={e} type="button" onClick={() => addSticker(e)} className="rounded-lg p-1 hover:bg-white/10">{e}</button>)}
          </div>
        )}
      </div>

      {/* Text entry */}
      {tool === "text" && draft && (
        <div className="absolute inset-x-0 bottom-0 top-16 z-10 flex flex-col bg-black/70 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm">
          <div className="flex flex-1 items-center justify-center">
            <textarea autoFocus value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={3} placeholder={tr("Start typing")}
              className="w-full resize-none bg-transparent text-center text-3xl font-bold outline-none placeholder:text-white/40"
              style={draft.bg ? { color: contrastOn(draft.color) } : { color: draft.color }} />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setDraft({ ...draft, bg: !draft.bg })} aria-label={tr("Text background")}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-sm font-bold ${draft.bg ? "bg-white text-black" : "border-white"}`}>A</button>
            {COLORS.map((c) => (
              <button key={c} type="button" aria-label={tr("Colour {c}", { c })} onClick={() => setDraft({ ...draft, color: c })} style={{ background: c }}
                className={`h-7 w-7 shrink-0 rounded-full border-2 ${draft.color === c ? "border-white scale-110" : "border-white/30"}`} />
            ))}
          </div>
        </div>
      )}

      {busy !== null && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/80">
          <Loader2 className="h-8 w-8 animate-spin" />
          <p className="text-sm">{kind === "video" ? tr("Applying edits… {round}%", { round: Math.round(busy * 100) }) : tr("Saving…")}</p>
          {kind === "video" && <p className="max-w-xs text-center text-xs text-white/60">{tr("Videos are processed at normal speed, so keep this screen open.")}</p>}
        </div>
      )}

      {music && <MusicTrimDialog music={music} open={trimOpen} onOpenChange={setTrimOpen} onChange={(m) => onMusic?.(m)} />}
      <MusicSearchDialog open={musicOpen} onOpenChange={setMusicOpen} onPick={(m) => onMusic?.(m)} />
    </div>,
    document.body,
  );
}
