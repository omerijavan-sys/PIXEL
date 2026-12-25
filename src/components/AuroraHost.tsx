import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mic } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMusicPlayer } from "@/contexts/MusicPlayerContext";
import { AuroraWake, openAuroraVoice, wakeEnabled, wakeSupported } from "@/lib/aurora/wake";
import { tr } from "@/lib/i18n";

const loadVoice = () => import("@/components/AuroraVoice");
const AuroraVoice = lazy(() => loadVoice().then((m) => ({ default: m.AuroraVoice })));

/**
 * App-wide home of Aurora's voice: opens voice mode from the chat's mic button or "Hey Aurora", keeps the wake
 * word listening only while it's turned on and PIXEL is on screen (with a visible "listening" pill), and speaks
 * each new song's name while Aurora is the DJ.
 */
export const AuroraHost = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { currentTrack } = useMusicPlayer();
  const [open, setOpen] = useState(false);
  const [woken, setWoken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [wakeOn, setWakeOn] = useState(false);
  const [wakeStatus, setWakeStatus] = useState("");
  const openRef = useRef(false);
  openRef.current = open;

  useEffect(() => {
    const on = (e: Event) => {
      setWoken(Boolean((e as CustomEvent<{ woken?: boolean }>).detail?.woken));
      setLoaded(true); setOpen(true);
    };
    window.addEventListener("pixel:aurora-voice", on);
    return () => window.removeEventListener("pixel:aurora-voice", on);
  }, []);

  // "Hey Aurora" (full PIXEL Android app only)
  useEffect(() => {
    if (!wakeSupported() || !user) return;
    let alive = true, poll = 0;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    const wanted = () => alive && wakeEnabled() && !openRef.current && document.visibilityState === "visible";
    const stop = () => { window.clearInterval(poll); poll = 0; setWakeOn(false); void AuroraWake.stop().catch(() => undefined); };
    // the spotter stops itself after hearing the phrase, so keep nudging it while it's wanted
    const nudge = () => {
      if (!wanted()) return;
      void AuroraWake.start().then((r) => setWakeOn(r.listening || r.downloading)).catch(() => { stop(); setWakeStatus(tr("Allow the microphone for \"Hey Aurora\" in your phone's settings.")); });
    };
    const refresh = () => {
      if (!wanted()) { stop(); return; }
      nudge();
      if (!poll) poll = window.setInterval(nudge, 3000);
    };
    void (async () => {
      handles.push(await AuroraWake.addListener("wake", () => {
        if (!wanted()) return;
        stop();
        void loadVoice();
        openAuroraVoice(true);
      }));
      handles.push(await AuroraWake.addListener("status", (e) => setWakeStatus(/\d+%|^Say/.test(e.status) ? e.status : "")));
      refresh();
    })();
    window.addEventListener("pixel:aurora-wake-toggle", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false; stop();
      handles.forEach((h) => void h.remove());
      window.removeEventListener("pixel:aurora-wake-toggle", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [user]);

  // restart the wake word after voice mode closes
  useEffect(() => { if (!open) window.dispatchEvent(new Event("pixel:aurora-wake-toggle")); }, [open]);

  // DJ mode: say the name of each new song as it starts
  const lastAnnounced = useRef<string | null>(null);
  useEffect(() => {
    if (!currentTrack || open || currentTrack.id === lastAnnounced.current) return;
    lastAnnounced.current = currentTrack.id;
    void loadVoice().then(async (m) => {
      if (!m.isDjOn()) return;
      const { speak } = await import("@/lib/aurora/speech");
      await speak(tr("Up next, {title} by {artist}.", { title: currentTrack.title, artist: currentTrack.artist }));
    }).catch(() => undefined);
  }, [currentTrack, open]);

  return (
    <>
      {wakeOn && !open && (
        <button
          onClick={() => navigate("/settings")}
          aria-label={tr("Listening for \"Hey Aurora\". Tap to change it in Settings.")}
          className="fixed left-1/2 top-[max(0.4rem,env(safe-area-inset-top))] z-[70] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-medium text-white shadow backdrop-blur"
        >
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" /></span>
          <Mic className="h-3 w-3" />
          {/(\d+)%/.test(wakeStatus) ? tr("Getting \"Hey Aurora\" ready… {percent}%", { percent: wakeStatus.match(/(\d+)%/)![1] }) : wakeStatus && !/^Say/.test(wakeStatus) ? wakeStatus : tr("Say \"Hey Aurora\"")}
        </button>
      )}
      {loaded && (
        <Suspense fallback={null}>
          <AuroraVoice open={open} woken={woken} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
