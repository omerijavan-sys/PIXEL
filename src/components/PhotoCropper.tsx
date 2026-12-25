import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Minus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Slider } from "@/components/ui/slider";
import { loadImage } from "@/lib/media-edit";
import { tr } from "@/lib/i18n";

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const MAX_ZOOM = 5;

/**
 * Choose which part of a photo to keep: drag to move, pinch / scroll / slider to zoom.
 * The frame is a circle for profile photos and a wide banner for cover photos.
 * Only the framed part is exported, so it shows the same everywhere the photo appears.
 */
export function PhotoCropper({ file, shape, aspect, outputWidth, title, onDone, onCancel }: {
  file: File;
  shape: "circle" | "rect";
  aspect: number;
  outputWidth: number;
  title: string;
  onDone: (blob: Blob) => Promise<void> | void;
  onCancel: () => void;
}) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  useEffect(() => {
    let active = true;
    loadImage(url).then((i) => { if (active) setImg(i); }).catch(() => { toast.error(tr("Could not open this photo")); cancelRef.current(); });
    return () => { active = false; };
  }, [url]);

  // Frame size: as large as fits with some margin.
  const areaRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const maxW = Math.max(0, area.w - 32), maxH = Math.max(0, area.h - 48);
  const frame = maxW / maxH > aspect ? { w: maxH * aspect, h: maxH } : { w: maxW, h: maxW / aspect };

  // Image placement: zoom 1 = the photo just covers the frame; offset = photo centre relative to frame centre, in screen px.
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const base = img && frame.w ? Math.max(frame.w / img.naturalWidth, frame.h / img.naturalHeight) : 1;
  const scale = base * zoom;
  const dispW = (img?.naturalWidth ?? 0) * scale, dispH = (img?.naturalHeight ?? 0) * scale;
  const limit = (o: { x: number; y: number }, w = dispW, h = dispH) => ({
    x: clamp(o.x, -(w - frame.w) / 2, (w - frame.w) / 2),
    y: clamp(o.y, -(h - frame.h) / 2, (h - frame.h) / 2),
  });
  const setZoomKeep = (z: number) => {
    const nz = clamp(z, 1, MAX_ZOOM);
    if (!img) return setZoom(nz);
    const ratio = nz / zoom;
    setZoom(nz);
    setOffset((o) => limit({ x: o.x * ratio, y: o.y * ratio }, img.naturalWidth * base * nz, img.naturalHeight * base * nz));
  };

  // Drag with one pointer, pinch with two.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      setZoomKeep(pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist));
    } else {
      setOffset((o) => limit({ x: o.x + e.clientX - prev.x, y: o.y + e.clientY - prev.y }));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!img || saving) return;
    const outW = Math.min(outputWidth, Math.round(frame.w / scale));
    const outH = Math.round(outW / aspect);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, outW); canvas.height = Math.max(1, outH);
    const ctx = canvas.getContext("2d");
    if (!ctx) return toast.error(tr("Could not crop the photo"));
    // The frame's top-left, in the photo's own pixels.
    const sx = img.naturalWidth / 2 - (frame.w / 2 + offset.x) / scale;
    const sy = img.naturalHeight / 2 - (frame.h / 2 + offset.y) / scale;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, frame.w / scale, frame.h / scale, 0, 0, canvas.width, canvas.height);
    setSaving(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr("Could not save the photo")))), "image/jpeg", 0.9));
      await onDone(blob);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Could not save the photo"));
      setSaving(false);
    }
  };

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, []);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex select-none flex-col bg-black text-white">
      <div className="flex items-center justify-between px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onCancel} disabled={saving} aria-label={tr("Cancel")} className="rounded-full p-2 hover:bg-white/10"><X className="h-6 w-6" /></button>
        <span className="text-base font-semibold">{title}</span>
        <button type="button" onClick={() => void save()} disabled={!img || saving} className="flex items-center gap-1 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} {tr("Save")}
        </button>
      </div>

      <div ref={areaRef} className="relative min-h-0 flex-1 touch-none overflow-hidden" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onWheel={(e) => setZoomKeep(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}>
        {img && frame.w > 0 && (
          <>
            <img src={url} alt="" draggable={false} className="pointer-events-none absolute start-1/2 top-1/2 max-w-none"
              style={{ width: dispW, height: dispH, transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))` }} />
            {/* Everything outside the frame is dimmed. */}
            <div className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border-2 border-white/90 ${shape === "circle" ? "rounded-full" : "rounded-md"}`}
              style={{ width: frame.w, height: frame.h, boxShadow: "0 0 0 9999px rgba(0,0,0,0.6)" }}>
              {shape === "rect" && (
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/15" />)}
                </div>
              )}
            </div>
          </>
        )}
        {!img && <Loader2 className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-spin text-white/70" />}
      </div>

      <div className="space-y-2 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
        <p className="text-center text-xs text-white/60">{tr("Drag to choose what shows. Pinch or use the slider to zoom.")}</p>
        <div className="flex items-center gap-3">
          <button type="button" aria-label={tr("Zoom out")} onClick={() => setZoomKeep(zoom / 1.2)} className="rounded-full bg-white/15 p-1.5"><Minus className="h-4 w-4" /></button>
          <Slider aria-label={tr("Zoom")} value={[zoom]} min={1} max={MAX_ZOOM} step={0.01} onValueChange={([v]) => setZoomKeep(v)} className="flex-1" />
          <button type="button" aria-label={tr("Zoom in")} onClick={() => setZoomKeep(zoom * 1.2)} className="rounded-full bg-white/15 p-1.5"><Plus className="h-4 w-4" /></button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
