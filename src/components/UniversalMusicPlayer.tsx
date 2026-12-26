import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Heart, ListPlus, Music, Pause, Play, Plus, Radio, RotateCcw, Shuffle, SkipBack, SkipForward, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useMusicPlayer } from "@/contexts/MusicPlayerContext";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { addToPlaylist, createPlaylist, isSaved, myPlaylists, savedSongsPlaylist, unsave, type Playlist } from "@/lib/playlists";
import { tr } from "@/lib/i18n";

const MINI_KEY = "pixel_player_mini";
const formatTime = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;

/** A round play button that opens Music Hub, on the home screen while nothing is playing. */
const FloatingMusicButton = () => {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate("/music")}
      aria-label={tr("Open Music Hub")}
      className="fixed end-4 bottom-[13.5rem] z-40 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 via-primary to-cyan-400 shadow-elevated ring-2 ring-white/20 transition-transform hover:scale-110 active:scale-95"
    >
      <Music className="h-5 w-5 text-white drop-shadow" />
    </button>
  );
};

/**
 * The playing bar above the bottom tabs: replay, play or pause, next, save (heart), add to a playlist, and a
 * button that tucks it into a small bubble on the right edge so it stays out of the way.
 */
export const UniversalMusicPlayer = () => {
  const { currentTrack, isPlaying, togglePlayPause, setCurrentTrack, progress, duration, playNext, playPrevious, upNext, seekTo, replay, shuffle, setShuffle } = useMusicPlayer();
  const navigate = useNavigate();
  const { user } = useAuth();
  const location = useLocation();
  const [mini, setMini] = useState(() => { try { return localStorage.getItem(MINI_KEY) === "1"; } catch { return false; } });
  const [saved, setSaved] = useState(false);
  const [picking, setPicking] = useState(false);
  const [lists, setLists] = useState<Playlist[]>([]);
  const [newName, setNewName] = useState("");

  useEffect(() => { try { localStorage.setItem(MINI_KEY, mini ? "1" : "0"); } catch { /* private mode */ } }, [mini]);
  useEffect(() => {
    let live = true;
    setSaved(false);
    if (user && currentTrack) void isSaved(user.id, currentTrack.id).then((v) => { if (live) setSaved(v); }).catch(() => undefined);
    return () => { live = false; };
  }, [user, currentTrack]);

  if (!currentTrack) return location.pathname === "/home" ? <FloatingMusicButton /> : null;

  const pct = duration > 0 ? (progress / duration) * 100 : 0;
  const idx = upNext.findIndex((t) => t.id === currentTrack.id);
  const hasNext = idx >= 0 && idx < upNext.length - 1;
  /** Back to Music Hub, with the playing song open at the top. */
  const openNowPlaying = () => navigate("/music?now=1");
  const openMix = () => navigate("/music?mix=now");
  const cycleShuffle = () => {
    const next = shuffle === "off" ? "on" : shuffle === "on" ? "smart" : "off";
    setShuffle(next);
    toast.success(next === "on" ? tr("Shuffle on") : next === "smart" ? tr("Smart shuffle on: songs like these are mixed in") : tr("Shuffle off"));
  };
  const shuffleLabel = shuffle === "on" ? tr("Shuffle is on. Tap for smart shuffle") : shuffle === "smart" ? tr("Smart shuffle is on. Tap to turn shuffle off") : tr("Shuffle");
  const needUser = () => { if (!user) toast.info(tr("Sign in to save songs and make playlists")); return !user; };

  const toggleSave = async () => {
    if (needUser() || !user) return;
    if (saved) {
      if (await unsave(user.id, currentTrack.id)) { setSaved(false); toast.success(tr("Removed from Saved songs")); }
      return;
    }
    const list = await savedSongsPlaylist(user.id);
    const res = list ? await addToPlaylist(list.id, currentTrack) : "failed";
    if (res === "failed") toast.error(tr("Couldn't save this song. Try again."));
    else { setSaved(true); toast.success(tr("Saved to your Saved songs playlist")); }
  };
  const openPicker = async () => {
    if (needUser() || !user) return;
    setLists(await myPlaylists(user.id));
    setPicking(true);
  };
  const addTo = async (list: Playlist) => {
    const res = await addToPlaylist(list.id, currentTrack);
    if (res === "failed") toast.error(tr("Failed to add"));
    else toast.success(res === "already" ? tr("Already in playlist") : tr("Added to {name}", { name: list.name }));
    setPicking(false);
  };
  const createAndAdd = async () => {
    if (!user || !newName.trim()) return;
    const list = await createPlaylist(user.id, newName);
    setNewName("");
    if (list) await addTo(list); else toast.error(tr("Failed to create playlist"));
  };

  const art = currentTrack.albumArt
    ? <img src={currentTrack.albumArt} alt="" className="h-full w-full object-cover" />
    : <div className="flex h-full w-full items-center justify-center bg-primary/20"><Music className="h-5 w-5 text-primary" /></div>;

  const picker = (
    <Dialog open={picking} onOpenChange={setPicking}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader><DialogTitle>{tr("Add to Playlist")}</DialogTitle></DialogHeader>
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {lists.map((pl) => (
            <button key={pl.id} onClick={() => void addTo(pl)} className="w-full rounded-lg border border-border p-3 text-start text-sm font-medium hover:bg-accent/10">
              {pl.name}
            </button>
          ))}
          {lists.length === 0 && <p className="py-2 text-center text-sm text-muted-foreground">{tr("No playlists yet. Create one!")}</p>}
        </div>
        <div className="flex gap-2">
          <Input placeholder={tr("New playlist name...")} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void createAndAdd()} />
          <Button size="icon" onClick={() => void createAndAdd()} disabled={!newName.trim()} aria-label={tr("Create playlist")}><Plus className="h-4 w-4" /></Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (mini) {
    return (
      <>
        <div className="fixed end-0 bottom-[38%] z-50 flex items-center gap-1 rounded-s-full border border-e-0 border-white/15 bg-card/90 py-1 ps-1 pe-1.5 shadow-elevated backdrop-blur-xl">
          <Button variant="ghost" size="icon" className="h-7 w-6" onClick={() => setMini(false)} aria-label={tr("Show the music player")}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <button onClick={openNowPlaying} aria-label={tr("Open the song in Music Hub")} className="relative h-11 w-11 overflow-hidden rounded-full ring-2 ring-primary/60">
            <span className={`block h-full w-full ${isPlaying ? "animate-[spin_8s_linear_infinite]" : ""}`}>{art}</span>
            <svg viewBox="0 0 36 36" className="pointer-events-none absolute inset-0 -rotate-90" aria-hidden="true">
              <circle cx="18" cy="18" r="16.5" fill="none" stroke="hsl(var(--primary))" strokeWidth="2.5" strokeDasharray={`${(pct / 100) * 103.7} 103.7`} />
            </svg>
          </button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={togglePlayPause} aria-label={isPlaying ? tr("Pause") : tr("Play")}>
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
        </div>
        {picker}
      </>
    );
  }

  const icon = "h-8 w-8 sm:h-9 sm:w-9";
  return (
    <div className="fixed bottom-16 inset-x-0 z-50 border-t border-border bg-card/95 shadow-elevated backdrop-blur-xl">
      <div
        className="relative h-1 cursor-pointer bg-muted"
        onClick={(e) => {
          if (duration <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          seekTo(((e.clientX - rect.left) / rect.width) * duration);
        }}
      >
        <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="mx-auto max-w-2xl px-3 pb-1.5 pt-2">
        <div className="flex items-center gap-3">
          <button onClick={openNowPlaying} aria-label={tr("Open the song in Music Hub")} className="flex min-w-0 flex-1 items-center gap-3 text-start">
          <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded">{art}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{currentTrack.title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {currentTrack.artist}
              {currentTrack.platform === "audius" && (
                <> • <a href={currentTrack.sourceUrl || "https://audius.co"} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{tr("On Audius")}</a></>
              )}
              {duration > 0 && ` • ${formatTime(progress)} / ${formatTime(duration)}`}
            </p>
          </div>
          </button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setMini(true)} aria-label={tr("Tuck the player to the side")}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setCurrentTrack(null)} aria-label={tr("Close the player")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="mt-1 flex items-center justify-center gap-0.5 sm:gap-2">
          <Button variant="ghost" size="icon" className={`${icon} relative ${shuffle !== "off" ? "text-primary" : ""}`} onClick={cycleShuffle} aria-label={shuffleLabel} aria-pressed={shuffle !== "off"}>
            <Shuffle className="h-4 w-4" />
            {shuffle === "smart" && <Sparkles className="absolute end-1 top-1 h-2.5 w-2.5" />}
          </Button>
          <Button variant="ghost" size="icon" className={icon} onClick={playPrevious} aria-label={tr("Previous song")}><SkipBack className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className={icon} onClick={replay} aria-label={tr("Replay")}><RotateCcw className="h-4 w-4" /></Button>
          <Button size="icon" className="h-10 w-10 rounded-full" onClick={togglePlayPause} aria-label={isPlaying ? tr("Pause") : tr("Play")}>
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </Button>
          <Button variant="ghost" size="icon" className={icon} onClick={playNext} disabled={!hasNext} aria-label={tr("Next song")}><SkipForward className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className={icon} onClick={() => void toggleSave()} aria-label={saved ? tr("Remove from Saved songs") : tr("Save song")} aria-pressed={saved}>
            <Heart className={`h-4 w-4 ${saved ? "fill-primary text-primary" : ""}`} />
          </Button>
          <Button variant="ghost" size="icon" className={icon} onClick={() => void openPicker()} aria-label={tr("Add to Playlist")}><ListPlus className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className={icon} onClick={openMix} aria-label={tr("Track mix: songs like this one")}><Radio className="h-4 w-4" /></Button>
        </div>
      </div>
      {picker}
    </div>
  );
};
