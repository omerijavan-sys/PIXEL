/**
 * Photo and video edits as plain data, plus the drawing that turns them into pixels.
 * The editor preview and the exported file both go through drawFrame, so what you see is what is posted.
 * Positions and sizes are fractions of the output frame, so they hold at any resolution.
 */
import { IS_LITE, shrinkPhoto } from "@/lib/lite";
import { tr } from "@/lib/i18n";

export type Aspect = "original" | "1:1" | "4:5" | "16:9" | "9:16";
export const ASPECTS: { key: Aspect; label: string }[] = [
  { key: "original", label: tr("Original") },
  { key: "1:1", label: tr("Square") },
  { key: "4:5", label: "4:5" },
  { key: "9:16", label: "9:16" },
  { key: "16:9", label: "16:9" },
];

export const FILTERS = [
  { name: tr("Normal"), css: "" },
  { name: tr("Warm"), css: "sepia(30%) saturate(140%) brightness(110%)" },
  { name: tr("Cool"), css: "saturate(80%) hue-rotate(20deg) brightness(105%)" },
  { name: tr("Vintage"), css: "sepia(50%) contrast(90%) brightness(90%)" },
  { name: "B&W", css: "grayscale(100%)" },
  { name: tr("Vivid"), css: "saturate(180%) contrast(110%)" },
  { name: tr("Fade"), css: "contrast(80%) brightness(115%) saturate(70%)" },
  { name: tr("Drama"), css: "contrast(130%) brightness(90%) saturate(120%)" },
];

export interface TextItem { id: string; kind: "text"; text: string; color: string; bg: boolean; x: number; y: number; scale: number }
export interface StickerItem { id: string; kind: "sticker"; emoji: string; x: number; y: number; scale: number }
export type Overlay = TextItem | StickerItem;
export interface Stroke { color: string; width: number; points: [number, number][] }

export interface Edits {
  aspect: Aspect;
  rotation: 0 | 90 | 180 | 270;
  filter: number;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  overlays: Overlay[];
  strokes: Stroke[];
  trimStart: number;
  trimEnd: number | null;
  muted: boolean;
}

export const NO_EDITS: Edits = {
  aspect: "original", rotation: 0, filter: 0, brightness: 100, contrast: 100, saturation: 100, warmth: 0,
  overlays: [], strokes: [], trimStart: 0, trimEnd: null, muted: false,
};

/** Font sizes as a fraction of the frame width; the editor's on-screen overlays use the same numbers. */
export const TEXT_SIZE = 0.07;
export const STICKER_SIZE = 0.14;
export const TEXT_FONT = "700 {px}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const cssFilter = (e: Pick<Edits, "filter" | "brightness" | "contrast" | "saturation" | "warmth">) => {
  const parts = [FILTERS[e.filter]?.css ?? ""];
  if (e.brightness !== 100) parts.push(`brightness(${e.brightness}%)`);
  if (e.contrast !== 100) parts.push(`contrast(${e.contrast}%)`);
  if (e.saturation !== 100) parts.push(`saturate(${e.saturation}%)`);
  if (e.warmth > 0) parts.push(`sepia(${e.warmth * 0.6}%)`);
  if (e.warmth < 0) parts.push(`hue-rotate(${e.warmth * 0.3}deg)`);
  return parts.filter(Boolean).join(" ");
};

/** Black or white, whichever reads better on the given colour. */
export const contrastOn = (hex: string) => {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#000000" : "#ffffff";
};

const ratioOf = (aspect: Aspect, w: number, h: number) => {
  if (aspect === "original") return w / h;
  const [a, b] = aspect.split(":").map(Number);
  return a / b;
};

/** Output size for a source after rotation and crop, scaled so its short side is at most maxShort (and long side at most maxLong). */
export function outputSize(srcW: number, srcH: number, e: Pick<Edits, "aspect" | "rotation">, limits: { maxShort?: number; maxLong?: number }) {
  const turned = e.rotation % 180 !== 0;
  const rw = turned ? srcH : srcW, rh = turned ? srcW : srcH;
  const r = ratioOf(e.aspect, rw, rh);
  let cw: number, ch: number;
  if (rw / rh > r) { ch = rh; cw = rh * r; } else { cw = rw; ch = rw / r; }
  let scale = 1;
  if (limits.maxShort) scale = Math.min(scale, limits.maxShort / Math.min(cw, ch));
  if (limits.maxLong) scale = Math.min(scale, limits.maxLong / Math.max(cw, ch));
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(cw * scale), height: even(ch * scale), ratio: r };
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], W: number, H: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    if (!s.points.length) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width * W;
    ctx.beginPath();
    ctx.moveTo(s.points[0][0] * W, s.points[0][1] * H);
    for (const [x, y] of s.points.slice(1)) ctx.lineTo(x * W, y * H);
    if (s.points.length === 1) ctx.lineTo(s.points[0][0] * W + 0.1, s.points[0][1] * H);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawOverlays(ctx: CanvasRenderingContext2D, overlays: Overlay[], W: number, H: number) {
  for (const o of overlays) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (o.kind === "sticker") {
      const px = W * STICKER_SIZE * o.scale;
      ctx.font = `${px}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.fillText(o.emoji, o.x * W, o.y * H);
    } else {
      const px = W * TEXT_SIZE * o.scale;
      ctx.font = TEXT_FONT.replace("{px}", String(px));
      const lines = o.text.split("\n");
      const lh = px * 1.2;
      const pad = px * 0.35;
      const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const top = o.y * H - (lines.length * lh) / 2;
      if (o.bg) {
        ctx.fillStyle = o.color;
        const x = o.x * W - width / 2 - pad, y = top - pad / 2, w = width + pad * 2, h = lines.length * lh + pad, r = px * 0.3;
        ctx.beginPath();
        ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
        ctx.fillStyle = contrastOn(o.color);
      } else {
        ctx.fillStyle = o.color;
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = px * 0.15;
      }
      lines.forEach((line, i) => ctx.fillText(line, o.x * W, top + lh * i + lh / 2));
    }
    ctx.restore();
  }
}

/** Draws the source rotated, filtered and centre-cropped to fill W×H, then (optionally) the drawing and overlays. */
export function drawFrame(ctx: CanvasRenderingContext2D, src: CanvasImageSource, srcW: number, srcH: number, e: Edits, W: number, H: number, layers = true) {
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.filter = cssFilter(e) || "none";
  const turned = e.rotation % 180 !== 0;
  const rw = turned ? srcH : srcW, rh = turned ? srcW : srcH;
  const s = Math.max(W / rw, H / rh);
  ctx.translate(W / 2, H / 2);
  ctx.rotate((e.rotation * Math.PI) / 180);
  ctx.scale(s, s);
  ctx.drawImage(src, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();
  if (layers) {
    drawStrokes(ctx, e.strokes, W, H);
    drawOverlays(ctx, e.overlays, W, H);
  }
}

const sameLook = (e: Edits) =>
  e.aspect === "original" && e.rotation === 0 && e.filter === 0 && e.brightness === 100 && e.contrast === 100
  && e.saturation === 100 && e.warmth === 0 && !e.overlays.length && !e.strokes.length;

/** Whether the edits change the file at all (music is kept separately, so it doesn't count). */
export const hasEdits = (e: Edits, duration?: number) =>
  !sameLook(e) || e.muted || e.trimStart > 0.05 || (e.trimEnd !== null && duration !== undefined && e.trimEnd < duration - 0.05);

export const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(tr("Could not read the photo")));
  img.src = url;
});

/** Renders an edited photo as a JPEG, at most 2048px on its long side. */
export async function renderPhoto(file: Blob, e: Edits): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const { width, height } = outputSize(img.naturalWidth, img.naturalHeight, e, { maxLong: 2048 });
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(tr("Your device can't edit photos"));
    drawFrame(ctx, img, img.naturalWidth, img.naturalHeight, e, width, height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr("Could not save the photo")))), "image/jpeg", 0.92));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * A photo as it goes online: at most 2048px (less in Lite), and without the place and phone details a camera
 * writes into it. GIFs keep moving. `edited`: it came out of renderPhoto() already.
 */
export async function photoForUpload(photo: Blob, edited = false): Promise<Blob> {
  if (!photo.type.startsWith("image/") || photo.type === "image/gif") return photo;
  let clean = photo;
  if (!edited) {
    try {
      clean = await renderPhoto(photo, NO_EDITS);
    } catch (error) {
      console.error("[media] Could not prepare the photo", error);
    }
  }
  return IS_LITE ? shrinkPhoto(clean) : clean;
}

const VIDEO_MIMES = [
  { mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
  { mime: "video/mp4", ext: "mp4" },
  { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
  { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
  { mime: "video/webm", ext: "webm" },
];

export const canRenderVideo = () =>
  typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement !== "undefined"
  && typeof HTMLCanvasElement.prototype.captureStream === "function" && VIDEO_MIMES.some((c) => MediaRecorder.isTypeSupported(c.mime));

/**
 * Re-records a video with the edits applied (trim, crop, rotation, filters, drawing, overlays, sound off).
 * Runs at playback speed, like the upload compressor, at up to 720p (1080p with hd).
 */
export async function renderVideo(file: Blob, e: Edits, opts: { hd?: boolean; onProgress?: (f: number) => void } = {}) {
  const choice = VIDEO_MIMES.find((c) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c.mime));
  if (!choice || !canRenderVideo()) throw new Error(tr("This device can't apply video edits"));
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.playsInline = true;
  video.preload = "auto";
  let audio: AudioContext | null = null;
  try {
    await new Promise<void>((resolve, reject) => { video.onloadedmetadata = () => resolve(); video.onerror = () => reject(new Error(tr("Could not read the video"))); });
    const { videoWidth: vw, videoHeight: vh, duration } = video;
    const start = Math.max(0, Math.min(e.trimStart, duration));
    const end = Math.min(duration, e.trimEnd ?? duration);
    const { width, height } = outputSize(vw, vh, e, { maxShort: opts.hd ? 1080 : 720 });
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(tr("This device can't apply video edits"));
    const stream = canvas.captureStream(30);
    if (!e.muted) {
      try {
        audio = new AudioContext();
        const dest = audio.createMediaStreamDestination();
        audio.createMediaElementSource(video).connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch { /* silent clip */ }
    } else {
      video.muted = true;
    }
    video.currentTime = start;
    await new Promise<void>((resolve) => { video.onseeked = () => resolve(); });
    drawFrame(ctx, video, vw, vh, e, width, height);

    const recorder = new MediaRecorder(stream, { mimeType: choice.mime, videoBitsPerSecond: opts.hd ? 6_000_000 : 2_500_000, audioBitsPerSecond: 128_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
    const finished = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error(tr("Recording failed"))); });
    let stopped = false;
    const stop = () => { if (!stopped) { stopped = true; video.pause(); if (recorder.state !== "inactive") recorder.stop(); } };
    const draw = () => {
      if (stopped) return;
      drawFrame(ctx, video, vw, vh, e, width, height);
      opts.onProgress?.(Math.min(1, (video.currentTime - start) / Math.max(0.1, end - start)));
      if (video.ended || video.currentTime >= end) return stop();
      const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(draw); else requestAnimationFrame(draw);
    };
    video.onended = stop;
    recorder.start(1000);
    await video.play();
    draw();
    const timeout = setTimeout(stop, (end - start) * 1500 + 15_000);
    await finished;
    clearTimeout(timeout);
    const blob = new Blob(chunks, { type: choice.mime.split(";")[0] });
    if (!blob.size) throw new Error(tr("Could not save the edited video"));
    return { file: blob, ext: choice.ext, contentType: blob.type };
  } finally {
    video.pause();
    URL.revokeObjectURL(url);
    void audio?.close().catch(() => undefined);
  }
}
