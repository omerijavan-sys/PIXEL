import { findYoutubeId } from "@/lib/music";
import { countSongPlay } from "@/lib/songs";
import { PixelAudio, nativeAudioAvailable, type NativeSong, type NativeState } from "@/lib/native-audio";
import { toast } from "sonner";
import { createContext, useContext, useState, useRef, useEffect, useCallback, ReactNode } from "react";
import { tr } from "@/lib/i18n";

export interface Track {
  id: string;
  title: string;
  artist: string;
  albumArt: string;
  platform: "youtube" | "deezer" | "spotify" | "apple" | "audius" | "pixel";
  /**
   * YouTube video ID for the youtube platform; Spotify and Deezer songs are looked up when played.
   * For Audius and PIXEL uploads it is the address of the whole song, which plays directly.
   */
  previewUrl: string;
  embedUrl?: string;
  /** Where the song came from, for the credit Audius asks for. */
  sourceUrl?: string;
}

export { playsDirect, directRun } from "@/lib/direct-play";
import { playsDirect, directRun } from "@/lib/direct-play";

type Engine = "yt" | "web" | "native" | null;

const nativeSong = (t: Track): NativeSong => ({ id: t.id, url: t.previewUrl, title: t.title, artist: t.artist, art: t.albumArt || undefined });

interface MusicPlayerContextType {
  currentTrack: Track | null;
  setCurrentTrack: (track: Track | null) => void;
  isPlayerVisible: boolean;
  isPlaying: boolean;
  togglePlayPause: () => void;
  progress: number;
  duration: number;
  queue: Track[];
  setQueue: (tracks: Track[]) => void;
  playNext: () => void;
  seekTo: (seconds: number) => void;
  /** Starts the current song again from the beginning. */
  replay: () => void;
  pause: () => void;
  resume: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextType>({
  currentTrack: null,
  setCurrentTrack: () => {},
  isPlayerVisible: false,
  isPlaying: false,
  togglePlayPause: () => {},
  progress: 0,
  duration: 0,
  queue: [],
  setQueue: () => {},
  playNext: () => {},
  replay: () => {},
  pause: () => {},
  resume: () => {},
  seekTo: () => {},
});

export const useMusicPlayer = () => useContext(MusicPlayerContext);

// Load YouTube IFrame API
let ytApiReady = false;
let ytApiPromise: Promise<void> | null = null;

const loadYTApi = (): Promise<void> => {
  if (ytApiReady) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise<void>((resolve) => {
    if ((window as any).YT && (window as any).YT.Player) {
      ytApiReady = true;
      resolve();
      return;
    }
    (window as any).onYouTubeIframeAPIReady = () => {
      ytApiReady = true;
      resolve();
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(tag);
  });
  return ytApiPromise;
};

export const MusicPlayerProvider = ({ children }: { children: ReactNode }) => {
  const [currentTrack, setCurrentTrackState] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [queue, setQueue] = useState<Track[]>([]);
  const ytPlayerRef = useRef<any>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number>(0);
  const pendingTrackRef = useRef<Track | null>(null);
  /** Which player has the current song: YouTube's, the browser's audio, or PIXEL's Android media service. */
  const engineRef = useRef<Engine>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Kept in refs because the players are made once and would otherwise remember the first queue.
  const queueRef = useRef<Track[]>([]);
  queueRef.current = queue;
  const playNextRef = useRef<() => void>(() => {});

  // Create hidden container for YT player
  useEffect(() => {
    const div = document.createElement("div");
    div.id = "yt-player-container";
    div.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;overflow:hidden;pointer-events:none;";
    document.body.appendChild(div);
    ytContainerRef.current = div;

    const inner = document.createElement("div");
    inner.id = "yt-player";
    div.appendChild(inner);

    return () => {
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
      }
      clearInterval(timerRef.current);
      document.body.removeChild(div);
    };
  }, []);

  // The browser's audio player, for Audius and PIXEL songs on the website, in Lite, and wherever the Android
  // media service is missing.
  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audioRef.current = audio;
    const mine = () => engineRef.current === "web";
    const onTime = () => { if (mine()) setProgress(audio.currentTime); };
    const onLength = () => { if (mine() && Number.isFinite(audio.duration)) setDuration(audio.duration); };
    const onPlay = () => { if (mine()) setIsPlaying(true); };
    const onPause = () => { if (mine()) setIsPlaying(false); };
    const onEnded = () => { if (mine()) { setIsPlaying(false); setProgress(0); playNextRef.current(); } };
    const onError = () => {
      if (!mine() || !audio.src) return;
      setIsPlaying(false);
      toast.error(tr("Couldn't play \"{title}\". Trying the next song.", { title: pendingTrackRef.current?.title ?? "" }));
      playNextRef.current();
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("durationchange", onLength);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("durationchange", onLength);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, []);

  // What PIXEL's Android media service says: it moves through the songs itself, also with the app closed.
  const onNativeState = useCallback((s: NativeState) => {
    if (!s.id) return;
    if (engineRef.current !== "native") {
      // The app was reopened while the service kept playing: show that song again.
      if (engineRef.current !== null || !s.playing) return;
      engineRef.current = "native";
    }
    setIsPlaying(s.playing);
    setProgress(s.position);
    if (s.duration > 0) setDuration(s.duration);
    if (s.id !== pendingTrackRef.current?.id) {
      const known = queueRef.current.find((t) => t.id === s.id);
      const track: Track = known ?? {
        id: s.id, title: s.title ?? "", artist: s.artist ?? "", albumArt: s.art ?? "",
        platform: s.id.startsWith("pixel-") ? "pixel" : "audius", previewUrl: s.url ?? "",
      };
      pendingTrackRef.current = track;
      setCurrentTrackState(track);
      if (known) countSongPlay(known);
    }
    if (s.ended) {
      setIsPlaying(false);
      playNextRef.current(); // the next song in the list may be a YouTube one, which plays while the app is open
    }
  }, []);

  useEffect(() => {
    if (!nativeAudioAvailable()) return;
    const handles = [
      PixelAudio.addListener("state", onNativeState),
      PixelAudio.addListener("error", (e) => {
        if (engineRef.current !== "native") return;
        toast.error(tr("Couldn't play \"{title}\". Trying the next song.", { title: pendingTrackRef.current?.title ?? "" }));
        playNextRef.current();
      }),
    ];
    void PixelAudio.getState().then(onNativeState).catch(() => {});
    return () => { handles.forEach((h) => void h.then((x) => x.remove())); };
  }, [onNativeState]);

  // Progress ticker
  useEffect(() => {
    if (isPlaying && (engineRef.current === "yt" || engineRef.current === "native")) {
      timerRef.current = window.setInterval(() => {
        if (engineRef.current === "native") {
          void PixelAudio.getState().then(onNativeState).catch(() => {});
          return;
        }
        try {
          const p = ytPlayerRef.current;
          if (p && p.getCurrentTime) {
            setProgress(p.getCurrentTime());
            setDuration(p.getDuration());
          }
        } catch {}
      }, engineRef.current === "native" ? 1000 : 500);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [isPlaying, currentTrack, onNativeState]);

  const initPlayer = useCallback(async (videoId: string) => {
    await loadYTApi();
    const YT = (window as any).YT;
    if (engineRef.current !== "yt") return; // a song that plays directly was chosen meanwhile

    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.loadVideoById(videoId);
        return;
      } catch {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }
    }

    const container = ytContainerRef.current;
    if (!container) return;
    let inner = document.getElementById("yt-player");
    if (inner) inner.remove();
    inner = document.createElement("div");
    inner.id = "yt-player";
    container.appendChild(inner);

    ytPlayerRef.current = new YT.Player("yt-player", {
      height: "1",
      width: "1",
      videoId,
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        rel: 0,
      },
      events: {
        onReady: (e: any) => {
          if (engineRef.current !== "yt") return;
          e.target.playVideo();
          setIsPlaying(true);
        },
        onStateChange: (e: any) => {
          if (engineRef.current !== "yt") return;
          if (e.data === YT.PlayerState.PLAYING) {
            setIsPlaying(true);
            setDuration(e.target.getDuration());
          } else if (e.data === YT.PlayerState.PAUSED) {
            setIsPlaying(false);
          } else if (e.data === YT.PlayerState.ENDED) {
            setIsPlaying(false);
            setProgress(0);
            playNextRef.current();
          }
        },
        onError: () => {
          if (engineRef.current !== "yt") return;
          setIsPlaying(false);
          playNextRef.current();
        },
      },
    });
  }, []);

  /** Silences every player but the one about to play. */
  const quietOthers = useCallback((keep: Engine) => {
    if (keep !== "yt") { try { ytPlayerRef.current?.pauseVideo?.(); } catch { /* nothing playing */ } }
    if (keep !== "web") audioRef.current?.pause();
    if (keep !== "native" && engineRef.current === "native" && nativeAudioAvailable()) void PixelAudio.stop().catch(() => {});
  }, []);

  /** Lock-screen and headphone controls for songs the browser plays. */
  const showOnLockScreen = useCallback((track: Track) => {
    if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title, artist: track.artist, artwork: track.albumArt ? [{ src: track.albumArt, sizes: "480x480" }] : [],
      });
      navigator.mediaSession.setActionHandler("play", () => void audioRef.current?.play());
      navigator.mediaSession.setActionHandler("pause", () => audioRef.current?.pause());
      navigator.mediaSession.setActionHandler("nexttrack", () => playNextRef.current());
    } catch { /* some browsers have only part of it */ }
  }, []);

  const handleSetTrack = useCallback((track: Track | null) => {
    if (!track) {
      quietOthers(null);
      try { ytPlayerRef.current?.stopVideo?.(); } catch {}
      if (audioRef.current) audioRef.current.removeAttribute("src");
      engineRef.current = null;
      setCurrentTrackState(null);
      pendingTrackRef.current = null;
      setIsPlaying(false);
      setProgress(0);
      setDuration(0);
      return;
    }

    setCurrentTrackState(track);
    pendingTrackRef.current = track;
    setProgress(0);
    setDuration(0);

    if (playsDirect(track)) {
      countSongPlay(track);
      if (nativeAudioAvailable()) {
        quietOthers("native");
        engineRef.current = "native";
        const run = directRun(queueRef.current, track);
        setIsPlaying(true);
        void PixelAudio.setQueue({ songs: run.songs.map(nativeSong), index: run.index }).catch(() => {
          setIsPlaying(false);
          toast.error(tr("Couldn't play \"{title}\". Trying the next song.", { title: track.title }));
        });
        return;
      }
      quietOthers("web");
      engineRef.current = "web";
      const audio = audioRef.current;
      if (!audio) return;
      audio.src = track.previewUrl;
      showOnLockScreen(track);
      void audio.play().catch(() => setIsPlaying(false));
      return;
    }

    quietOthers("yt");
    engineRef.current = "yt";
    if (track.platform === "youtube") {
      void initPlayer(track.previewUrl);
    } else if (track.platform === "spotify" || track.platform === "deezer") {
      setIsPlaying(false);
      void findYoutubeId({ title: track.title, artist: track.artist }).then((id) => {
        if (pendingTrackRef.current !== track) return; // another song was chosen meanwhile
        if (id) void initPlayer(id);
        else toast.error(tr("Couldn't find \"{title}\" to play. Try another song.", { title: track.title }));
      });
    }
  }, [initPlayer, quietOthers, showOnLockScreen]);

  const pause = useCallback(() => {
    if (engineRef.current === "web") audioRef.current?.pause();
    else if (engineRef.current === "native") void PixelAudio.pause().catch(() => {});
    else { try { ytPlayerRef.current?.pauseVideo?.(); } catch { /* nothing playing */ } }
    setIsPlaying(false);
  }, []);
  const resume = useCallback(() => {
    if (engineRef.current === "web") void audioRef.current?.play().catch(() => {});
    else if (engineRef.current === "native") void PixelAudio.play().catch(() => {});
    else { try { ytPlayerRef.current?.playVideo?.(); } catch { return; } }
    setIsPlaying(true);
  }, []);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    if (isPlaying) pause();
    else resume();
  }, [currentTrack, isPlaying, pause, resume]);

  const playNext = useCallback(() => {
    const songs = queueRef.current;
    const idx = songs.findIndex((t) => t.id === pendingTrackRef.current?.id);
    if (idx >= 0 && idx < songs.length - 1) handleSetTrack(songs[idx + 1]);
  }, [handleSetTrack]);
  playNextRef.current = playNext;

  const seekTo = useCallback((seconds: number) => {
    if (engineRef.current === "web" && audioRef.current) audioRef.current.currentTime = seconds;
    else if (engineRef.current === "native") void PixelAudio.seek({ seconds }).catch(() => {});
    else {
      const p = ytPlayerRef.current;
      if (!p?.seekTo) return;
      p.seekTo(seconds, true);
    }
    setProgress(seconds);
  }, []);

  const replay = useCallback(() => {
    seekTo(0);
    resume();
  }, [seekTo, resume]);

  return (
    <MusicPlayerContext.Provider
      value={{
        currentTrack,
        setCurrentTrack: handleSetTrack,
        isPlayerVisible: !!currentTrack,
        isPlaying,
        togglePlayPause,
        progress,
        duration,
        queue,
        setQueue,
        playNext,
        seekTo,
        replay,
        pause,
        resume,
      }}
    >
      {children}
    </MusicPlayerContext.Provider>
  );
};
