import { useEffect, useRef, useState } from "react";
import { Music } from "lucide-react";
import type { PostMusic } from "@/lib/music";

type YTPlayer = {
  playVideo(): void; pauseVideo(): void; seekTo(s: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number; destroy(): void; setVolume(v: number): void;
};
declare global {
  interface Window { YT?: { Player: new (el: HTMLElement, opts: unknown) => YTPlayer; PlayerState: { ENDED: number } }; onYouTubeIframeAPIReady?: () => void }
}

let ytApi: Promise<NonNullable<Window["YT"]>> | null = null;
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytApi) {
    ytApi = new Promise((resolve) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT!); };
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    });
  }
  return ytApi;
}

export const DEFAULT_CLIP = 20;

/** Label plus playback of the trimmed part of a song: direct audio when we have it, else a YouTube player kept off-screen. */
export function MusicPlayback({ music, play: wantPlay = true, className = "" }: { music: PostMusic; play?: boolean; className?: string }) {
  const [silenced, setSilenced] = useState(false);
  const play = wantPlay && !silenced;
  const audio = useRef<HTMLAudioElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const start = Math.max(0, music.start ?? 0);
  const len = Math.max(3, music.len ?? DEFAULT_CLIP);

  useEffect(() => { if (!wantPlay) setSilenced(false); }, [wantPlay]);

  // A story viewer opening silences songs elsewhere on the page (but not its own).
  useEffect(() => {
    const onSilence = () => { if (!host.current?.closest("[data-story-viewer]")) setSilenced(true); };
    window.addEventListener("pixel:silence", onSilence);
    return () => window.removeEventListener("pixel:silence", onSilence);
  }, []);

  // Direct audio file
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const loop = () => { if (el.currentTime >= start + len) el.currentTime = start; };
    el.addEventListener("timeupdate", loop);
    if (play) { el.currentTime = start; el.play().catch(() => undefined); } else el.pause();
    return () => { el.removeEventListener("timeupdate", loop); el.pause(); };
  }, [play, music.url, start, len]);

  // YouTube fallback (Spotify no longer serves previews)
  useEffect(() => {
    if (!play || music.url || !music.ytId || !host.current) return;
    let player: YTPlayer | null = null;
    let timer = 0;
    let dead = false;
    const mount = document.createElement("div");
    host.current.appendChild(mount);
    void loadYouTubeApi().then((YT) => {
      if (dead) return;
      player = new YT.Player(mount, {
        width: 200, height: 200, videoId: music.ytId,
        playerVars: { autoplay: 1, controls: 0, playsinline: 1, start: Math.floor(start), rel: 0, modestbranding: 1, origin: window.location.origin },
        events: {
          onReady: () => { player?.seekTo(start, true); player?.playVideo(); },
          onStateChange: (e: { data: number }) => { if (e.data === YT.PlayerState.ENDED) { player?.seekTo(start, true); player?.playVideo(); } },
        },
      });
      timer = window.setInterval(() => {
        try { if (player && player.getCurrentTime() >= start + len) player.seekTo(start, true); } catch { /* not ready */ }
      }, 400);
    });
    return () => { dead = true; window.clearInterval(timer); try { player?.destroy(); } catch { /* gone */ } mount.remove(); };
  }, [play, music.url, music.ytId, start, len]);

  return (
    <div className={`flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1 text-xs text-white backdrop-blur ${className}`}>
      <Music className="h-3.5 w-3.5" />
      <span className="max-w-[60vw] truncate">{music.title}{music.artist ? ` · ${music.artist}` : ""}</span>
      {music.url && <audio ref={audio} src={music.url} preload="auto" />}
      <div ref={host} aria-hidden="true" className="pointer-events-none fixed -start-[400px] top-0 h-[200px] w-[200px] opacity-0" />
    </div>
  );
}
