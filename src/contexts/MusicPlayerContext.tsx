import { findYoutubeId } from "@/lib/music";
import { toast } from "sonner";
import { createContext, useContext, useState, useRef, useEffect, useCallback, ReactNode } from "react";
import { tr } from "@/lib/i18n";

export interface Track {
  id: string;
  title: string;
  artist: string;
  albumArt: string;
  platform: "youtube" | "deezer" | "spotify" | "apple";
  previewUrl: string; // YouTube video ID for the youtube platform; Spotify and Deezer songs are looked up when played
  embedUrl?: string;
}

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

  // Progress ticker
  useEffect(() => {
    if (isPlaying && ytPlayerRef.current) {
      timerRef.current = window.setInterval(() => {
        try {
          const p = ytPlayerRef.current;
          if (p && p.getCurrentTime) {
            setProgress(p.getCurrentTime());
            setDuration(p.getDuration());
          }
        } catch {}
      }, 500);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [isPlaying]);

  // Kept in refs because the player is made once and would otherwise remember the first queue.
  const queueRef = useRef<Track[]>([]);
  queueRef.current = queue;
  const playNextRef = useRef<() => void>(() => {});

  const initPlayer = useCallback(async (videoId: string) => {
    await loadYTApi();
    const YT = (window as any).YT;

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
          e.target.playVideo();
          setIsPlaying(true);
        },
        onStateChange: (e: any) => {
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
          setIsPlaying(false);
          playNextRef.current();
        },
      },
    });
  }, []);

  const handleSetTrack = useCallback((track: Track | null) => {
    if (!track) {
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.stopVideo(); } catch {}
      }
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

    if (track.platform === "youtube") {
      void initPlayer(track.previewUrl);
    } else if (track.platform === "spotify" || track.platform === "deezer") {
      try { ytPlayerRef.current?.pauseVideo(); } catch { /* nothing was playing */ }
      setIsPlaying(false);
      setDuration(0);
      void findYoutubeId({ title: track.title, artist: track.artist }).then((id) => {
        if (pendingTrackRef.current !== track) return; // another song was chosen meanwhile
        if (id) void initPlayer(id);
        else toast.error(tr("Couldn't find \"{title}\" to play. Try another song.", { title: track.title }));
      });
    }
  }, [initPlayer]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    const p = ytPlayerRef.current;
    if (!p) return;
    try {
      if (isPlaying) {
        p.pauseVideo();
        setIsPlaying(false);
      } else {
        p.playVideo();
        setIsPlaying(true);
      }
    } catch {}
  }, [currentTrack, isPlaying]);

  const playNext = useCallback(() => {
    const songs = queueRef.current;
    const idx = songs.findIndex((t) => t.id === pendingTrackRef.current?.id);
    if (idx >= 0 && idx < songs.length - 1) handleSetTrack(songs[idx + 1]);
  }, [handleSetTrack]);
  playNextRef.current = playNext;

  const seekTo = useCallback((seconds: number) => {
    const p = ytPlayerRef.current;
    if (p && p.seekTo) {
      p.seekTo(seconds, true);
      setProgress(seconds);
    }
  }, []);

  const replay = useCallback(() => {
    const p = ytPlayerRef.current;
    try { p?.seekTo?.(0, true); p?.playVideo?.(); setProgress(0); setIsPlaying(true); } catch { /* no song loaded yet */ }
  }, []);
  const pause = useCallback(() => {
    try { ytPlayerRef.current?.pauseVideo?.(); } catch { /* nothing playing */ }
    setIsPlaying(false);
  }, []);
  const resume = useCallback(() => {
    try { ytPlayerRef.current?.playVideo?.(); setIsPlaying(true); } catch { /* nothing loaded */ }
  }, []);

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
