import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";

/**
 * Aurora's ears and voice in PIXEL. A spoken request is recorded on the device and written down by PIXEL's
 * pixel-aurora function, which also counts it against the day's voice allowance. Her voice is the phone's own
 * text-to-speech (Android) or the browser's.
 */
const BASE = import.meta.env.VITE_SUPABASE_URL as string;
const AURORA_URL = `${BASE}/functions/v1/pixel-aurora`;
const native = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
const nativeTTS = () => native() && Capacitor.isPluginAvailable("TextToSpeech");

export type Allowance = { allowed: boolean; used?: number; limit?: number | null; level?: number; reason?: string };
export class VoiceLimitError extends Error {
  constructor(public allowance: Allowance) { super("limit"); }
}

async function token(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error("signed_out");
  return t;
}

export const canRecord = () => typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

export type Listener = { stop: () => void };
type ListenOpts = {
  onLevel?: (level: number) => void;
  onSpeech?: () => void;
  onText: (text: string, allowance: Allowance) => void;
  onError: (code: string, err?: unknown) => void;
  onEnd?: () => void;
};

/** Records one request (stops about a second after you finish speaking) and returns what was said. */
export async function listenOnce(o: ListenOpts): Promise<Listener> {
  if (!canRecord()) { o.onError("unsupported"); o.onEnd?.(); return { stop() {} }; }
  let done = false, cancelled = false, spoke = false, tick = 0;
  let stream: MediaStream | null = null, ctx: AudioContext | null = null, rec: MediaRecorder | null = null;
  const finish = () => {
    if (done) return; done = true;
    window.clearInterval(tick);
    stream?.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => undefined);
    o.onEnd?.();
  };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    o.onError((e as Error)?.name === "NotAllowedError" ? "not-allowed" : "no-mic", e); finish(); return { stop() {} };
  }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx = new AC(); void ctx.resume().catch(() => undefined);
  const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
  rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream?.getTracks().forEach((t) => t.stop());
    if (cancelled || !spoke) { finish(); return; }
    try {
      const blob = new Blob(chunks, { type: (rec?.mimeType || "audio/webm").split(";")[0] });
      const r = await fetch(AURORA_URL, { method: "POST", headers: { "Content-Type": blob.type, Authorization: `Bearer ${await token()}` }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429 && j.error === "limit") o.onError("limit", new VoiceLimitError(j));
      else if (!r.ok) o.onError(j.error ?? "stt-failed");
      else o.onText(String(j.text ?? "").trim(), j as Allowance);
    } catch (e) { o.onError((e as Error)?.message === "signed_out" ? "signed_out" : "stt-failed", e); }
    finish();
  };
  rec.start(250);
  // voice-activity detection: learn the room's noise, then stop shortly after the person stops talking
  const t0 = Date.now(); let floor = 0, samples = 0, lastVoice = 0;
  tick = window.setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length), now = Date.now();
    o.onLevel?.(Math.min(1, rms * 8));
    if (samples < 4) { floor = (floor * samples + rms) / (samples + 1); samples++; return; }
    const loud = rms > Math.max(0.018, floor * 3);
    if (loud) { if (!spoke) o.onSpeech?.(); spoke = true; lastVoice = now; }
    else if (!spoke) floor = floor * 0.95 + rms * 0.05;
    const stopNow = (spoke && now - lastVoice > 900) || (!spoke && now - t0 > 8000) || now - t0 > 20000;
    if (stopNow && rec?.state === "recording") { window.clearInterval(tick); rec.stop(); }
  }, 100);
  return { stop: () => { cancelled = true; window.clearInterval(tick); if (rec?.state === "recording") rec.stop(); else finish(); } };
}

/** A turn in the chat. A person's turn can carry up to two photos (JPEG data URLs) for Aurora to look at. */
export type ChatMsg = { role: "user" | "assistant"; content: string; images?: string[] };
export type AuroraContext = { page?: string; playing?: string; name?: string };

/** Aurora's answer. "voice" answers are short and plain, for speaking aloud. */
export async function askAurora(messages: ChatMsg[], mode: "voice" | "text", context: AuroraContext = {}, extra: { magic?: boolean } = {}): Promise<string> {
  // Only the newest photos go along; older turns keep their words.
  const last = messages.length - 1;
  const sent = messages.slice(-16).map((m) => (m.images?.length && m === messages[last] ? m : { role: m.role, content: m.content }));
  const r = await fetch(AURORA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ messages: sent, mode, context, magic: !!extra.magic }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.reply) throw new Error(j.error ?? "ai_unavailable");
  return String(j.reply);
}

export async function voiceAllowance(): Promise<Allowance | null> {
  const { data, error } = await db.rpc("voice_allowance");
  if (error) return null;
  return data as Allowance;
}

/* ---------------- Aurora's voice ---------------- */
let webVoice: SpeechSynthesisVoice | null | undefined;
const FEMALE = /female|woman|samantha|karen|moira|tessa|serena|ava\b|allison|susan|zira|hazel|aria|jenny|libby|sonia|google uk english female|google us english/i;
const MALE = /\bmale\b|daniel|david|mark|george|alex\b|fred/i;
async function pickWebVoice(): Promise<SpeechSynthesisVoice | null> {
  if (webVoice !== undefined) return webVoice;
  const s = window.speechSynthesis; if (!s) return (webVoice = null);
  let vs = s.getVoices();
  if (!vs.length) vs = await new Promise((res) => { const t = setTimeout(() => res(s.getVoices()), 1200); s.addEventListener("voiceschanged", () => { clearTimeout(t); res(s.getVoices()); }, { once: true }); });
  const en = vs.filter((v) => /^en/i.test(v.lang)), pool = en.filter((v) => !MALE.test(v.name));
  webVoice = [...(pool.length ? pool : en)].sort((a, b) => Number(FEMALE.test(b.name)) - Number(FEMALE.test(a.name)) || Number(b.localService) - Number(a.localService))[0] ?? null;
  return webVoice;
}

let speakGen = 0;
export function stopSpeaking() {
  speakGen++;
  try { window.speechSynthesis?.cancel(); } catch { /* nothing to stop */ }
  if (nativeTTS()) void import("@capacitor-community/text-to-speech").then((m) => m.TextToSpeech.stop()).catch(() => undefined);
}

/** Speaks the text and resolves when she has finished (or was stopped). */
export async function speak(text: string): Promise<void> {
  const say = text.replace(/[*_#`>~]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/https?:\/\/\S+/g, "").trim();
  if (!say) return;
  const gen = ++speakGen;
  if (nativeTTS()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      for (const part of say.match(/[^.!?\n]+[.!?]*/g) ?? [say]) {
        if (gen !== speakGen) return;
        await TextToSpeech.speak({ text: part.trim(), lang: "en-US", rate: 1.0, pitch: 1.05, volume: 1.0, category: "playback" });
      }
      return;
    } catch { /* fall back to the WebView's voice */ }
  }
  const s = window.speechSynthesis; if (!s) return;
  const voice = await pickWebVoice();
  await new Promise<void>((resolve) => {
    if (gen !== speakGen) return resolve();
    const u = new SpeechSynthesisUtterance(say);
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    u.rate = 1.02; u.pitch = 1.05;
    u.onend = () => resolve(); u.onerror = () => resolve();
    s.cancel(); s.speak(u);
    // some browsers never fire onend for long text: give up after a generous wait
    window.setTimeout(resolve, Math.min(120000, 4000 + say.length * 90));
  });
}

/** A short two-note chime so you hear that Aurora caught you. */
export function chime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new AC(); const t = c.currentTime;
    [[659, 0], [988, 0.14]].forEach(([f, d]) => { const o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.value = f; o.connect(g); g.connect(c.destination); g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.3, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28); o.start(t + d); o.stop(t + d + 0.3); });
    window.setTimeout(() => void c.close().catch(() => undefined), 700);
  } catch { /* silent */ }
}
