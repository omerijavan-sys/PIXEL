import { Music, Pause, Play, Radio, RotateCcw, Shuffle, SkipBack, SkipForward, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useMusicPlayer, type Track } from "@/contexts/MusicPlayerContext";
import { playsDirect } from "@/lib/direct-play";
import { tr } from "@/lib/i18n";

const time = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;

/** The playing song, large, at the top of Music Hub: what tapping the playing bar or its bubble opens. */
export function NowPlaying({ onMix, onClose }: { onMix: (t: Track) => void; onClose: () => void }) {
  const { currentTrack, isPlaying, togglePlayPause, progress, duration, seekTo, playNext, playPrevious, replay, shuffle, setShuffle, upNext, setCurrentTrack } = useMusicPlayer();
  if (!currentTrack) return null;
  const at = upNext.findIndex((t) => t.id === currentTrack.id);
  const coming = at >= 0 ? upNext.slice(at + 1, at + 6) : [];
  const nextShuffle = shuffle === "off" ? "on" : shuffle === "on" ? "smart" : "off";

  return (
    <section className="relative mb-6 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-primary/25 via-card to-card p-5" aria-label={tr("Now playing")}>
      <Button variant="ghost" size="icon" className="absolute end-2 top-2 h-8 w-8" onClick={onClose} aria-label={tr("Hide")}>
        <X className="h-4 w-4" />
      </Button>
      <div className="mx-auto aspect-square w-full max-w-[16rem] overflow-hidden rounded-2xl shadow-elevated">
        {currentTrack.albumArt
          ? <img src={currentTrack.albumArt} alt="" className="h-full w-full object-cover" />
          : <div className="flex h-full w-full items-center justify-center bg-primary/20"><Music className="h-16 w-16 text-primary" /></div>}
      </div>
      <div className="mt-4 text-center">
        <p className="truncate text-lg font-bold">{currentTrack.title}</p>
        <p className="truncate text-sm text-muted-foreground">{currentTrack.artist}</p>
        {currentTrack.platform === "audius" && (
          <a href={currentTrack.sourceUrl || "https://audius.co"} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline">{tr("On Audius")}</a>
        )}
        {playsDirect(currentTrack) && <p className="mt-1 text-[11px] text-muted-foreground">{tr("Keeps playing when you close PIXEL")}</p>}
        {currentTrack.suggested && <p className="mt-1 text-[11px] text-primary">{tr("Added by smart shuffle")}</p>}
      </div>
      <div className="mt-4">
        <Slider value={[Math.min(progress, duration || 0)]} max={Math.max(duration, 1)} step={1} disabled={duration <= 0}
          onValueChange={([v]) => seekTo(v)} aria-label={tr("Song position")} />
        <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{time(progress)}</span><span>{duration > 0 ? time(duration) : "--:--"}</span></div>
      </div>
      <div className="mt-2 flex items-center justify-center gap-3">
        <Button variant="ghost" size="icon" className={`relative h-10 w-10 ${shuffle !== "off" ? "text-primary" : ""}`} onClick={() => setShuffle(nextShuffle)}
          aria-label={shuffle === "on" ? tr("Shuffle is on. Tap for smart shuffle") : shuffle === "smart" ? tr("Smart shuffle is on. Tap to turn shuffle off") : tr("Shuffle")} aria-pressed={shuffle !== "off"}>
          <Shuffle className="h-5 w-5" />
          {shuffle === "smart" && <Sparkles className="absolute end-1.5 top-1.5 h-3 w-3" />}
        </Button>
        <Button variant="ghost" size="icon" className="h-11 w-11" onClick={playPrevious} aria-label={tr("Previous song")}><SkipBack className="h-6 w-6" /></Button>
        <Button size="icon" className="h-14 w-14 rounded-full" onClick={togglePlayPause} aria-label={isPlaying ? tr("Pause") : tr("Play")}>
          {isPlaying ? <Pause className="h-7 w-7" /> : <Play className="h-7 w-7" />}
        </Button>
        <Button variant="ghost" size="icon" className="h-11 w-11" onClick={playNext} disabled={!coming.length} aria-label={tr("Next song")}><SkipForward className="h-6 w-6" /></Button>
        <Button variant="ghost" size="icon" className="h-10 w-10" onClick={replay} aria-label={tr("Replay")}><RotateCcw className="h-5 w-5" /></Button>
      </div>
      <p className="mt-1 text-center text-[11px] text-muted-foreground">
        {shuffle === "smart" ? tr("Smart shuffle: songs like these are mixed in") : shuffle === "on" ? tr("Shuffle on") : "\u00a0"}
      </p>
      <Button variant="secondary" className="mt-3 w-full" onClick={() => onMix(currentTrack)}>
        <Radio className="me-2 h-4 w-4" /> {tr("Track mix: songs like this one")}
      </Button>
      {coming.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Up next")}</p>
          <div className="space-y-1">
            {coming.map((t) => (
              <button key={t.id} onClick={() => setCurrentTrack(t)} className="flex w-full items-center gap-2 rounded-lg p-1.5 text-start hover:bg-accent/10">
                {t.albumArt ? <img src={t.albumArt} alt="" className="h-8 w-8 rounded object-cover" /> : <Music className="h-8 w-8 rounded bg-primary/10 p-1.5 text-primary" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{t.title}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">{t.artist}{t.suggested ? ` • ${tr("Suggested")}` : ""}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
