import { IS_LITE } from "@/lib/lite";
import { tr } from "@/lib/i18n";

export interface CompressedVideo { file: File | Blob; ext: string; contentType: string; compressed: boolean }

// PIXEL Lite uploads at 480p / 1.2 Mbps: about half the data, and still clear on a phone screen.
const MIN_SIZE = (IS_LITE ? 3 : 6) * 1024 * 1024; // smaller clips are already cheap to stream
const MAX_SECONDS = 300;          // re-encoding runs at playback speed, so cap how long we'll wait
const MAX_SHORT_SIDE = IS_LITE ? 480 : 720;
const VIDEO_BPS = IS_LITE ? 1_200_000 : 2_500_000;
const HD_SHORT_SIDE = 1080; // Nova and up
const HD_VIDEO_BPS = 6_000_000;
const AUDIO_BPS = 96_000;

const MIME_CANDIDATES: { mime: string; ext: string }[] = [
  { mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
  { mime: "video/mp4", ext: "mp4" },
  { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
  { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
  { mime: "video/webm", ext: "webm" },
];

const original = (file: File): CompressedVideo => ({
  file, ext: file.name.split(".").pop()?.toLowerCase() || "mp4", contentType: file.type || "video/mp4", compressed: false,
});

/**
 * Re-encodes a video in the browser at up to 720p / 2.5 Mbps so feeds load quickly.
 * Falls back to the untouched original whenever the browser can't do it, the clip is
 * already small or very long, or the result isn't meaningfully smaller.
 */
export async function compressVideo(file: File, onProgress?: (fraction: number) => void, opts: { hd?: boolean } = {}): Promise<CompressedVideo> {
  const shortSide = opts.hd ? HD_SHORT_SIDE : MAX_SHORT_SIDE;
  const videoBps = opts.hd ? HD_VIDEO_BPS : VIDEO_BPS;
  if (file.size < MIN_SIZE || typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined"
    || typeof HTMLCanvasElement.prototype.captureStream !== "function") return original(file);
  const choice = MIME_CANDIDATES.find((c) => MediaRecorder.isTypeSupported(c.mime));
  if (!choice) return original(file);

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = objectUrl;
  video.playsInline = true;
  video.preload = "auto";
  let audioContext: AudioContext | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error(tr("Could not read the video")));
    });
    const { videoWidth, videoHeight, duration } = video;
    if (!videoWidth || !videoHeight || !Number.isFinite(duration) || duration > MAX_SECONDS) return original(file);

    const scale = Math.min(1, shortSide / Math.min(videoWidth, videoHeight));
    const width = Math.max(2, Math.round((videoWidth * scale) / 2) * 2);
    const height = Math.max(2, Math.round((videoHeight * scale) / 2) * 2);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return original(file);

    const stream = canvas.captureStream(30);
    // Route the sound through Web Audio into the recording; it is never connected to the speakers.
    try {
      audioContext = new AudioContext();
      const source = audioContext.createMediaElementSource(video);
      const destination = audioContext.createMediaStreamDestination();
      source.connect(destination);
      destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    } catch { /* no audio track: record picture only */ }

    const recorder = new MediaRecorder(stream, { mimeType: choice.mime, videoBitsPerSecond: videoBps, audioBitsPerSecond: AUDIO_BPS });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const finished = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error(tr("Recording failed")));
    });

    let stopped = false;
    const stop = () => { if (!stopped) { stopped = true; if (recorder.state !== "inactive") recorder.stop(); } };
    const draw = () => {
      if (stopped) return;
      ctx.drawImage(video, 0, 0, width, height);
      onProgress?.(Math.min(1, video.currentTime / duration));
      if (video.ended) return stop();
      const anyVideo = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (anyVideo.requestVideoFrameCallback) anyVideo.requestVideoFrameCallback(draw); else requestAnimationFrame(draw);
    };
    video.onended = stop;

    recorder.start(1000);
    await video.play();
    draw();
    const timeout = setTimeout(stop, duration * 1500 + 10_000);
    await finished;
    clearTimeout(timeout);

    const blob = new Blob(chunks, { type: choice.mime.split(";")[0] });
    // A cut-off recording (timeout) or a barely-smaller one isn't worth swapping in.
    if (!video.ended || blob.size === 0 || blob.size > file.size * 0.9) return original(file);
    return { file: blob, ext: choice.ext, contentType: blob.type, compressed: true };
  } catch (error) {
    console.warn("[compress-video] Falling back to the original file", error);
    return original(file);
  } finally {
    video.pause();
    URL.revokeObjectURL(objectUrl);
    void audioContext?.close().catch(() => undefined);
  }
}
