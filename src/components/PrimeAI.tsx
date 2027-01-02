import { IS_PLAY } from "@/lib/play";
import { useState, useRef, useEffect, lazy, Suspense } from "react";
import { useLocation } from "react-router-dom";
import { Image as ImageIcon, Loader2, Mic, Minus, Music2, Paperclip, Send, Share2, Sparkles, Volume2, VolumeX, Wand2, X, Flag } from "lucide-react";
import { toast } from "sonner";
import { AuroraOrb, type AuroraState } from "@/components/AuroraOrb";
import { ImageCard, SongCard } from "@/components/AuroraCreations";
import { useMusicPlayer } from "@/contexts/MusicPlayerContext";
import { askAurora, speak, stopSpeaking, type ChatMsg } from "@/lib/aurora/speech";
import { openAuroraVoice, setWakeEnabled, wakeEnabled, wakeSupported } from "@/lib/aurora/wake";
import { quack, setMagic, shareLine, sillyOpener, useMagic } from "@/lib/aurora/magic";
import { parseSongSpec, SONG_PROMPT, type SongSpec } from "@/lib/aurora/songComposer";
import { requestPermissions } from "@/lib/permissions";
import { tr } from "@/lib/i18n";
import { db } from "@/lib/db";

// The Markdown renderer is large; fetch it only once a reply is actually shown.
const ReactMarkdown = lazy(() => import("react-markdown"));

type Mode = "chat" | "image" | "song";
type Creation = { kind: "image"; prompt: string; seed: number } | { kind: "song"; spec: SongSpec };
type Msg = ChatMsg & { creation?: Creation };

const IMAGE_INTENT = /\b(?:create|generate|draw|make|paint|design|imagine)\s+(?:me\s+)?(?:an?\s+|some\s+)?(?:image|picture|photo|artwork|art|illustration|logo|wallpaper|poster|cover)\b\s*(?:of|for|showing|with|about)?\s*(.*)/i;
const SONG_INTENT = /\b(?:create|write|make|compose|produce|generate)\s+(?:me\s+)?(?:an?\s+)?(?:\w+\s+)?(?:song|beat|track|tune|jingle)\b\s*(?:about|on|for|called|named|with)?\s*(.*)/i;
const VOICE_OUT_KEY = "pixel_aurora_voice_out";

/** Flags an AI answer to the team (kept with the shared reports, under the reporter's own account). */
const reportAnswer = async (answer: string) => {
  const { data } = await db.auth.getUser();
  if (!data.user) { toast.info(tr("Sign in to report this")); return; }
  const { error } = await db.schema("public").from("reports").insert({ reporter_id: data.user.id, target_type: "user", target_id: data.user.id, reason: "AI answer", details: `PIXEL Aurora said: ${answer}`.slice(0, 500) });
  if (error) toast.error(tr("Could not send your report. Try again."));
  else toast.success(tr("Thanks. We'll review it, and we won't say who reported it."));
};

const SUGGESTIONS = () => [tr("Create an image of a neon Nairobi skyline"), tr("Write a song about summer love"), tr("Write a caption for my photo"), tr("Tell me a short story")];

/** A photo shrunk to at most 1024 px, as a JPEG data URL, for Aurora to look at. */
const photoUrl = (file: File, max = 1024) => new Promise<string>((resolve, reject) => {
  const img = new Image();
  const src = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(src);
    resolve(c.toDataURL("image/jpeg", 0.8));
  };
  img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("bad image")); };
  img.src = src;
});

/**
 * Aurora, PIXEL's AI, with the same screen and buttons as Aurora in Primegram X: voice mode, "Hey Aurora",
 * Chat, Create image and Create song, photos to look at, Aurora's voice on or off, magic mode, and a
 * button that shrinks her to an orb.
 */
export const PrimeAI = ({ showLauncher = true }: { showLauncher?: boolean }) => {
  const location = useLocation();
  const { currentTrack } = useMusicPlayer();
  const [isOpen, setIsOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [mode, setMode] = useState<Mode>("chat");
  const [photos, setPhotos] = useState<string[]>([]);
  const [voiceOut, setVoiceOut] = useState(() => { try { return localStorage.getItem(VOICE_OUT_KEY) === "1"; } catch { return false; } });
  const [wake, setWake] = useState(wakeEnabled);
  const magic = useMagic();
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isLoading]);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const { prompt } = (event as CustomEvent<{ prompt?: string }>).detail ?? {};
      if (prompt) setInput(prompt);
      setIsOpen(true);
      setMinimized(false);
    };
    window.addEventListener("pixel:open-ai", handleOpen);
    return () => window.removeEventListener("pixel:open-ai", handleOpen);
  }, []);
  useEffect(() => {
    const sync = () => setWake(wakeEnabled());
    window.addEventListener("pixel:aurora-wake-toggle", sync);
    return () => window.removeEventListener("pixel:aurora-wake-toggle", sync);
  }, []);

  const close = () => { stopSpeaking(); setSpeaking(false); setIsOpen(false); setMinimized(false); };
  const say = async (text: string) => {
    if (!voiceOut) return;
    setSpeaking(true);
    try { await speak(text); } finally { setSpeaking(false); }
  };
  const toggleVoiceOut = () => {
    const v = !voiceOut;
    setVoiceOut(v);
    try { localStorage.setItem(VOICE_OUT_KEY, v ? "1" : "0"); } catch { /* private mode */ }
    if (!v) { stopSpeaking(); setSpeaking(false); }
    toast.success(v ? tr("Aurora will read her answers aloud") : tr("Aurora's voice is off"));
  };
  const toggleMagic = () => {
    const v = !magic;
    setMagic(v);
    if (v) {
      quack();
      const line = sillyOpener();
      setMessages((prev) => [...prev, { role: "assistant", content: line }]);
      void say(line);
    }
  };
  const flipWake = async () => {
    if (!wakeSupported()) { toast.info(tr("\"Hey Aurora\" works in the PIXEL Android app")); return; }
    const on = !wake;
    if (on) {
      const granted = await requestPermissions(["microphone"]).catch(() => ({} as Record<string, string>));
      if (granted.microphone && granted.microphone !== "granted") { toast.error(tr("Allow the microphone to use Hey Aurora")); return; }
      toast.success(tr("Say \"Hey Aurora\" while PIXEL is open"));
    }
    setWakeEnabled(on); setWake(on);
  };
  const voice = () => { close(); setTimeout(() => openAuroraVoice(), 150); };

  const attach = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const urls = await Promise.all([...files].filter((f) => f.type.startsWith("image/")).slice(0, 2 - photos.length).map((f) => photoUrl(f)));
      setPhotos((p) => [...p, ...urls].slice(0, 2));
    } catch { toast.error(tr("Couldn't read that photo")); }
    if (fileRef.current) fileRef.current.value = "";
  };

  const context = () => ({
    page: location.pathname.replace(/^\//, "") || "home",
    playing: currentTrack ? `${currentTrack.title} by ${currentTrack.artist}` : undefined,
  });

  const handleSend = async (text = input) => {
    const words = text.trim();
    if ((!words && !photos.length) || isLoading) return;
    const im = IMAGE_INTENT.exec(words), sm = SONG_INTENT.exec(words);
    const wantImage = !photos.length && (mode === "image" || !!im);
    const wantSong = !photos.length && !wantImage && (mode === "song" || !!sm);
    const userMsg: Msg = { role: "user", content: words, images: photos.length ? photos : undefined };
    const next = [...messages, userMsg];
    setMessages(next);
    setInput("");
    setPhotos([]);
    setIsLoading(true);
    try {
      if (wantImage) {
        const subject = (mode === "image" ? words : im?.[1] || words).trim() || words;
        setMessages((prev) => [...prev, { role: "assistant", content: tr("Here you go ✨"), creation: { kind: "image", prompt: subject, seed: Math.floor(Math.random() * 1e6) } }]);
        return;
      }
      if (wantSong) {
        const subject = (mode === "song" ? words : sm?.[1] || words).trim() || words;
        const raw = await askAurora([{ role: "user", content: SONG_PROMPT + subject }], "text", context());
        const spec = parseSongSpec(raw, subject.slice(0, 40));
        setMessages((prev) => [...prev, { role: "assistant", content: tr("I wrote and produced \"{title}\" for you 🎶", { title: spec.title }), creation: { kind: "song", spec } }]);
        return;
      }
      const chat = next.map(({ role, content, images }) => ({ role, content, images }));
      const reply = await askAurora(chat, "text", context(), { magic });
      if (magic) quack();
      setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
      void say(reply);
    } catch (e) {
      const signedOut = (e as Error)?.message === "signed_out";
      setMessages((prev) => [...prev, { role: "assistant", content: signedOut ? tr("Please log in to talk to Aurora") : tr("Sorry, I'm having trouble connecting. Please try again! 😅") }]);
    } finally {
      setIsLoading(false);
    }
  };

  const shareReply = async (text: string) => {
    const r = await shareLine(text);
    if (r === "copied") toast.success(tr("Copied"));
  };
  const lastReply = [...messages].reverse().find((m) => m.role === "assistant" && !m.creation)?.content;
  const state: AuroraState = speaking ? "speaking" : isLoading ? "thinking" : "idle";
  const chips: { m: Mode; label: string; icon: typeof ImageIcon }[] = [
    { m: "chat", label: tr("Chat"), icon: Sparkles }, { m: "image", label: tr("Create image"), icon: ImageIcon }, { m: "song", label: tr("Create song"), icon: Music2 },
  ];
  const round = "flex h-9 w-9 items-center justify-center rounded-full bg-white/10 backdrop-blur";

  return (
    <>
      {isOpen && minimized && (
        <button onClick={() => setMinimized(false)} aria-label={tr("Open Aurora")} className="fixed bottom-24 start-3 z-[80] rounded-full transition-transform active:scale-95"
          style={{ filter: "drop-shadow(0 6px 14px rgba(80,60,220,.55))" }}>
          <AuroraOrb size={60} state={state} />
        </button>
      )}
      {isOpen && !minimized && (
        <div className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#07061a] text-white">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.35),transparent_60%),radial-gradient(ellipse_at_bottom_right,rgba(6,182,212,0.22),transparent_55%)]" />
          <div className="relative z-10 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button onClick={toggleVoiceOut} aria-label={voiceOut ? tr("Mute Aurora's voice") : tr("Let Aurora read her answers aloud")} aria-pressed={voiceOut} className={round}>
              {voiceOut ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-white/50" />}
            </button>
            <h2 className="bg-gradient-to-r from-cyan-300 via-violet-300 to-fuchsia-300 bg-clip-text text-lg font-black tracking-[0.35em] text-transparent">{tr("AURORA")}</h2>
            <div className="flex gap-2">
              <button onClick={toggleMagic} aria-label={magic ? tr("Turn magic mode off") : tr("Turn magic mode on")} aria-pressed={magic}
                className={`flex h-9 w-9 items-center justify-center rounded-full backdrop-blur ${magic ? "bg-fuchsia-500/70 shadow-[0_0_14px_rgba(217,70,239,.8)]" : "bg-white/10"}`}>
                <Wand2 className="h-4 w-4" />
              </button>
              {magic && lastReply && <button onClick={() => void shareReply(lastReply)} aria-label={tr("Share Aurora's last line")} className={round}><Share2 className="h-4 w-4" /></button>}
              <button onClick={() => setMinimized(true)} aria-label={tr("Shrink Aurora to an orb")} className={round}><Minus className="h-4 w-4" /></button>
              <button onClick={close} aria-label={tr("Close")} className={round}><X className="h-4 w-4" /></button>
            </div>
          </div>

          <div ref={scrollRef} className="relative z-10 flex flex-1 flex-col overflow-y-auto px-4 pb-2">
            <div className={`flex flex-col items-center transition-all ${messages.length ? "py-2" : "py-6"}`}>
              <AuroraOrb size={messages.length ? 84 : 190} state={state} />
              <p className="mt-2 text-xs text-white/60">
                {speaking ? tr("Speaking…") : isLoading ? (mode === "song" ? tr("Composing…") : tr("Thinking…")) : messages.length ? "" : tr("Ask me anything, or have me make something")}
              </p>
            </div>
            {messages.length === 0 && (
              <div className="mb-3 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS().map((s) => (
                  <button key={s} onClick={() => setInput(s)} className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs backdrop-blur active:scale-95">{s}</button>
                ))}
              </div>
            )}
            <div className="space-y-3">
              {messages.map((msg, i) => (
                <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`aurora-glass max-w-[88%] rounded-2xl px-4 py-2.5 text-sm ${msg.role === "user" ? "aurora-glass-user" : ""}`}>
                    {msg.role === "assistant" ? (
                      <div className="prose prose-sm prose-invert max-w-none [&>p]:m-0">
                        <Suspense fallback={<p className="whitespace-pre-wrap">{msg.content}</p>}>
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </Suspense>
                      </div>
                    ) : msg.content}
                    {msg.images?.map((src, k) => <img key={k} src={src} alt="" className="mt-2 max-h-48 rounded-xl" />)}
                    {msg.creation?.kind === "image" && <ImageCard prompt={msg.creation.prompt} seed={msg.creation.seed} />}
                    {msg.creation?.kind === "song" && <SongCard spec={msg.creation.spec} />}
                    {msg.role === "assistant" && msg.content && !msg.creation && (
                      <button onClick={() => void shareReply(msg.content)} aria-label={tr("Share reply")} className="mt-1 flex items-center gap-1 text-[10px] text-white/50"><Share2 className="h-3 w-3" />{tr("Share")}</button>
                    )}
                    {msg.role === "assistant" && (msg.content || msg.creation) && (
                      <button onClick={() => void reportAnswer(msg.content || JSON.stringify(msg.creation))} aria-label={tr("Report")} className="mt-1 flex items-center gap-1 text-[10px] text-white/50"><Flag className="h-3 w-3" />{tr("Report")}</button>
                    )}
                  </div>
                </div>
              ))}
              {isLoading && messages[messages.length - 1]?.role === "user" && (
                <div className="flex justify-start">
                  <div className="aurora-glass flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm text-white/80"><Loader2 className="h-4 w-4 animate-spin" />{mode === "song" ? tr("Composing…") : tr("Thinking…")}</div>
                </div>
              )}
            </div>
          </div>

          <div className="relative z-10 px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mb-2 flex gap-2 overflow-x-auto scrollbar-hide">
              <button onClick={voice} className="flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-300 to-cyan-400 px-3 py-1.5 text-xs font-bold text-black"><Mic className="h-3.5 w-3.5" />{tr("Voice mode")}</button>
              {chips.map((c) => (
                <button key={c.m} onClick={() => setMode(c.m)} aria-pressed={mode === c.m}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs ${mode === c.m ? "border-transparent bg-gradient-to-r from-cyan-400 to-fuchsia-500 font-semibold text-black" : "border-white/15 bg-white/10"}`}>
                  <c.icon className="h-3.5 w-3.5" />{c.label}
                </button>
              ))}
              {!IS_PLAY && <button onClick={() => void flipWake()} aria-pressed={wake}
                className={`ms-auto flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs ${wake ? "border-transparent bg-green-400 font-semibold text-black" : "border-white/15 bg-white/10"}`}>
                <Mic className="h-3.5 w-3.5" />{wake ? tr("Hey Aurora on") : tr("Hey Aurora off")}
              </button>}
            </div>
            {photos.length > 0 && (
              <div className="mb-2 flex gap-2">
                {photos.map((src, k) => (
                  <div key={k} className="relative">
                    <img src={src} alt="" className="h-12 w-12 rounded-lg object-cover" />
                    <button onClick={() => setPhotos((p) => p.filter((_, i) => i !== k))} aria-label={tr("Remove photo")} className="absolute -end-1 -top-1 rounded-full bg-black/70 p-0.5"><X className="h-3 w-3" /></button>
                  </div>
                ))}
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void attach(e.target.files)} />
            <div className="aurora-glass flex items-center gap-2 rounded-[1.75rem] p-1.5">
              <button onClick={() => fileRef.current?.click()} disabled={photos.length >= 2} aria-label={tr("Add a photo")} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 disabled:opacity-40"><Paperclip className="h-4 w-4" /></button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleSend()}
                placeholder={mode === "image" ? tr("Describe the image…") : mode === "song" ? tr("What's the song about?") : tr("Ask Aurora...")}
                className="min-w-0 flex-1 bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-white/40"
              />
              <button onClick={voice} aria-label={tr("Voice mode")} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-300 to-cyan-400 text-black"><Mic className="h-4 w-4" /></button>
              <button onClick={() => void handleSend()} disabled={isLoading || (!input.trim() && !photos.length)} aria-label={tr("Send")} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-fuchsia-500 text-black disabled:opacity-40"><Send className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      )}

      {showLauncher && !isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          aria-label={tr("Open Aurora")}
          className="fixed bottom-24 end-4 z-[60] rounded-full transition-transform hover:scale-105 active:scale-95"
          style={{ filter: "drop-shadow(0 6px 14px rgba(80,60,220,.55))" }}
        >
          <AuroraOrb size={56} />
        </button>
      )}
    </>
  );
};
