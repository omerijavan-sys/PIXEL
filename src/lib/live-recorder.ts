import { IS_LITE } from "@/lib/lite";

export type RecordedPart = { blob: Blob; ext: "mp4" | "webm"; seconds: number };
/** `cut`: the Live went on for longer than we record. */
export type LiveRecording = { streamId: string; parts: RecordedPart[]; seconds: number; bytes: number; cut: boolean };

const TYPES: [mime: string, ext: RecordedPart["ext"]][] = [
  ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "mp4"], // plays everywhere, iPhones included
  ["video/webm;codecs=vp8,opus", "webm"],
  ["video/webm", "webm"],
  ["video/mp4", "mp4"],
];
const VIDEO_BPS = IS_LITE ? 500_000 : 900_000;
/** Cloudflare refuses uploads of more than 100 MB, so a long Live becomes several files. */
export const PART_SECONDS = 600;
const PART_BYTES = 80 * 1024 * 1024;
export const MAX_PARTS = 6;

const format = () => (typeof MediaRecorder === "undefined" ? undefined : TYPES.find(([mime]) => MediaRecorder.isTypeSupported(mime)));
export const canRecordLive = () => !!format();

/** Films the host's own camera while they are live. Nothing leaves the phone until they share the replay. */
export class LiveRecorder {
  private parts: RecordedPart[] = [];
  private current: { recorder: MediaRecorder; done: Promise<void> } | null = null;
  private cut = false;

  constructor(private stream: MediaStream, private streamId: string, private partSeconds = PART_SECONDS) {}

  start() {
    const chosen = format();
    if (!chosen) return;
    const [mimeType, ext] = chosen;
    const recorder = new MediaRecorder(this.stream, { mimeType, videoBitsPerSecond: VIDEO_BPS, audioBitsPerSecond: 64_000 });
    const chunks: Blob[] = [];
    let bytes = 0;
    const from = performance.now();
    const next = () => {
      if (this.current?.recorder !== recorder || recorder.state === "inactive") return;
      recorder.stop();
      this.current = null;
      if (this.parts.length + 1 < MAX_PARTS) this.start();
      else this.cut = true;
    };
    const timer = setTimeout(next, this.partSeconds * 1000);
    const place = this.parts.length;
    this.parts.push({ blob: new Blob(), ext, seconds: 0 });
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
      bytes += event.data.size;
      if (bytes > PART_BYTES) next();
    };
    const done = new Promise<void>((resolve) => {
      recorder.onstop = () => {
        clearTimeout(timer);
        this.parts[place] = { blob: new Blob(chunks, { type: mimeType.split(";")[0] }), ext, seconds: Math.min(900, Math.round((performance.now() - from) / 1000)) };
        resolve();
      };
    });
    this.ending.push(done);
    this.current = { recorder, done };
    recorder.start(5000);
  }
  private ending: Promise<void>[] = [];

  /** Call this before the camera is switched off. Null when there is nothing worth keeping. */
  async finish(): Promise<LiveRecording | null> {
    const recorder = this.current?.recorder;
    this.current = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    await Promise.all(this.ending);
    const parts = this.parts.filter((part) => part.blob.size > 0 && part.seconds >= 1);
    const seconds = parts.reduce((sum, part) => sum + part.seconds, 0);
    if (seconds < 3) return null;
    return { streamId: this.streamId, parts, seconds, bytes: parts.reduce((sum, part) => sum + part.blob.size, 0), cut: this.cut };
  }
}
