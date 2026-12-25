import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Keyboard, Mic, MicOff, X } from "lucide-react";
import { AuroraOrb, type AuroraState } from "@/components/AuroraOrb";
import { useMusicPlayer, type Track } from "@/contexts/MusicPlayerContext";
import { hubTrack, loadHubSongs } from "@/lib/music";
import { parseIntent, type Intent, type Shelf } from "@/lib/aurora/intents";
import { askAurora, chime, listenOnce, speak, stopSpeaking, VoiceLimitError, type Allowance, type ChatMsg, type Listener } from "@/lib/aurora/speech";
import { tr } from "@/lib/i18n";

const SHELF_NAME: Record<Shelf, () => string> = {
  popular: () => tr("Popular"), kenya: () => tr("Kenya"), africa: () => tr("Afrobeats & Bongo"), amapiano: () => tr("Amapiano"),
  gospel: () => tr("Gospel"), hiphop: () => tr("Hip hop"), rnb: () => tr("R&B"), pop: () => tr("Pop"),
};

/** DJ mode lasts until turned off: Aurora announces each new song as it starts. */
let djOn = false;
export const isDjOn = () => djOn;

type Props = { open: boolean; woken: boolean; onClose: () => void };

/** Aurora's voice mode: listen, act or answer out loud, then listen again for a follow-up. */
export const AuroraVoice = ({ open, woken, onClose }: Props) => {
  const navigate = useNavigate();
  const location = useLocation();
  const music = useMusicPlayer();
  const [phase, setPhase] = useState<AuroraState>("idle");
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [note, setNote] = useState("");
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  const history = useRef<ChatMsg[]>([]);
  const listener = useRef<Listener | null>(null);
  const alive = useRef(false);
  const turns = useRef(0);

  const stopAll = useCallback(() => {
    alive.current = false;
    listener.current?.stop(); listener.current = null;
    stopSpeaking();
    setPhase("idle"); setLevel(0);
  }, []);

  const close = useCallback(() => { stopAll(); onClose(); }, [stopAll, onClose]);

  const playShelf = useCallback(async (shelf: Shelf): Promise<Track | null> => {
    const songs = (await loadHubSongs({ shelf: shelf === "popular" ? "top" : shelf })).map(hubTrack);
    if (!songs.length) return null;
    music.setQueue(songs); music.setCurrentTrack(songs[0]);
    return songs[0];
  }, [music]);

  /** Does what the request asks in the app. Returns what to say, or null to ask Aurora instead. */
  const act = useCallback(async (intent: Intent): Promise<string | null> => {
    switch (intent.type) {
      case "play": {
        const found = (await loadHubSongs({ q: intent.query }).catch(() => [])).map(hubTrack);
        if (!found.length) return tr("I couldn't find {query}. Try another song.", { query: intent.query });
        music.setQueue(found); music.setCurrentTrack(found[0]);
        return tr("Playing {title} by {artist}.", { title: found[0].title, artist: found[0].artist });
      }
      case "shelf": {
        const first = await playShelf(intent.shelf).catch(() => null);
        return first ? tr("Here's some {shelf}, starting with {title} by {artist}.", { shelf: SHELF_NAME[intent.shelf](), title: first.title, artist: first.artist }) : tr("I couldn't load those songs just now.");
      }
      case "dj": {
        const first = await playShelf(intent.shelf).catch(() => null);
        if (!first) return tr("I couldn't load those songs just now.");
        djOn = true;
        return tr("You got it, I'm your DJ. Kicking off with {title} by {artist}. Say \"stop being the DJ\" any time.", { title: first.title, artist: first.artist });
      }
      case "dj_off": djOn = false; return tr("Okay, DJ mode is off.");
      case "next": music.playNext(); return tr("Skipping to the next song.");
      case "replay": music.replay(); return tr("Playing it again from the start.");
      case "pause": music.pause(); return tr("Paused.");
      case "resume": music.resume(); return tr("Back on.");
      case "navigate": navigate(intent.path); return tr("Opening {page}.", { page: intent.page });
      default: return null;
    }
  }, [music, navigate, playShelf]);

  const listenTurn = useCallback(async () => {
    if (!alive.current) return;
    setPhase("listening"); setHeard(""); setNote("");
    listener.current = await listenOnce({
      onLevel: setLevel,
      onSpeech: () => setHeard("…"),
      onError: (code, err) => {
        if (!alive.current) return;
        setPhase("idle"); setLevel(0);
        if (code === "limit" && err instanceof VoiceLimitError) {
          setAllowance(err.allowance);
          setNote(tr("You've used today's {limit} voice requests. A PIXEL plan gives you more, and typing to Aurora is always free.", { limit: String(err.allowance.limit ?? 0) }));
        } else if (code === "not-allowed") setNote(tr("PIXEL needs your microphone for this. You can allow it in your phone or browser settings."));
        else if (code === "unsupported" || code === "no-mic") setNote(tr("This device can't record your voice. You can type to Aurora instead."));
        else if (code === "signed_out") setNote(tr("Sign in to talk to Aurora."));
        else setNote(tr("I didn't catch that. Tap the mic to try again."));
      },
      onText: async (text, a) => {
        if (!alive.current) return;
        setAllowance(a);
        setLevel(0);
        if (!text) { setPhase("idle"); setNote(tr("I didn't hear anything. Tap the mic and talk to me.")); return; }
        setHeard(text);
        setPhase("thinking");
        turns.current++;
        let answer: string | null = null;
        const intent = parseIntent(text);
        try {
          answer = await act(intent);
          if (answer === null) {
            history.current = [...history.current, { role: "user" as const, content: text }].slice(-12);
            const playing = music.currentTrack ? `${music.currentTrack.title} by ${music.currentTrack.artist}` : undefined;
            answer = await askAurora(history.current, "voice", { page: location.pathname.replace(/^\//, "") || "home", playing });
            history.current = [...history.current, { role: "assistant" as const, content: answer }];
          }
        } catch {
          answer = tr("Sorry, I'm having trouble connecting. Please try again!");
        }
        if (!alive.current) return;
        setSaid(answer);
        setPhase("speaking");
        await speak(answer);
        if (!alive.current) return;
        // a short follow-up without the wake word, unless she just started music or opened a page
        if (intent.type === "chat" && turns.current < 8) void listenTurn(); else setPhase("idle");
      },
      onEnd: () => setLevel(0),
    });
  }, [act, location.pathname, music.currentTrack]);

  useEffect(() => {
    if (!open) return;
    alive.current = true; turns.current = 0;
    setHeard(""); setSaid(""); setNote("");
    if (woken) chime();
    const t = window.setTimeout(() => void listenTurn(), woken ? 350 : 100);
    return () => { window.clearTimeout(t); stopAll(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const status = phase === "listening" ? tr("Listening…") : phase === "thinking" ? tr("Thinking…") : phase === "speaking" ? tr("Speaking…") : "";
  return (
    <div className="fixed inset-0 z-[90] flex flex-col overflow-hidden bg-[#07061a] text-white" role="dialog" aria-label={tr("Aurora voice")}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.35),transparent_60%),radial-gradient(ellipse_at_bottom_right,rgba(6,182,212,0.22),transparent_55%)]" />
      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <span className="w-9" />
        <h2 className="bg-gradient-to-r from-cyan-300 via-violet-300 to-fuchsia-300 bg-clip-text text-lg font-black tracking-[0.35em] text-transparent">{tr("AURORA")}</h2>
        <button onClick={close} aria-label={tr("Close")} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 backdrop-blur"><X className="h-4 w-4" /></button>
      </div>
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
        <AuroraOrb size={200} level={level} state={phase} />
        <p className="h-5 text-xs text-white/60">{status}</p>
        {heard && heard !== "…" && <p className="max-w-md text-lg font-semibold">“{heard}”</p>}
        {said && <div className="aurora-glass max-h-[30vh] max-w-md overflow-y-auto rounded-2xl px-4 py-3 text-sm leading-relaxed">{said}</div>}
        {note && <p className="max-w-sm text-sm text-amber-200">{note}</p>}
        {!heard && !said && !note && (
          <p className="max-w-xs text-sm text-white/70">{tr("Try \"play some gospel\", \"be my DJ\", \"open messages\", \"tell me a story\" or \"explain black holes\".")}</p>
        )}
      </div>
      <div className="relative z-10 flex items-center justify-center gap-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <button onClick={() => { close(); window.dispatchEvent(new CustomEvent("pixel:open-ai", { detail: {} })); }} aria-label={tr("Type to Aurora")} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 backdrop-blur"><Keyboard className="h-5 w-5" /></button>
        {phase === "listening" ? (
          <button onClick={() => { listener.current?.stop(); setPhase("idle"); }} aria-label={tr("Stop listening")} className="flex h-16 w-16 items-center justify-center rounded-full bg-white/15 ring-2 ring-cyan-300/60 backdrop-blur"><MicOff className="h-7 w-7" /></button>
        ) : (
          <button onClick={() => { stopSpeaking(); alive.current = true; turns.current = 0; void listenTurn(); }} disabled={phase === "thinking"} aria-label={tr("Talk to Aurora")} className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-emerald-300 to-cyan-400 text-black disabled:opacity-50"><Mic className="h-7 w-7" /></button>
        )}
        <span className="flex h-12 w-12 items-center justify-center text-[10px] leading-tight text-white/50">
          {allowance?.limit != null ? tr("{used} of {limit} today", { used: String(allowance.used ?? 0), limit: String(allowance.limit) }) : ""}
        </span>
      </div>
    </div>
  );
};
