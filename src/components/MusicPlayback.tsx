import { useEffect, useRef } from "react";
import { Music } from "lucide-react";
import type { PostMusic } from "@/lib/music";

/** Label plus playback for a story/post song: direct audio when we have it, else a hidden YouTube player. */
export function MusicPlayback({ music, play = true, className = "" }: { music: PostMusic; play?: boolean; className?: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    if (play) el.play().catch(() => undefined); else el.pause();
    return () => el.pause();
  }, [play, music.url]);
  return (
    <div className={`flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1 text-xs text-white backdrop-blur ${className}`}>
      <Music className="h-3.5 w-3.5" />
      <span className="max-w-[60vw] truncate">{music.title}{music.artist ? ` · ${music.artist}` : ""}</span>
      {music.url && <audio ref={audio} src={music.url} loop preload="auto" />}
      {!music.url && music.ytId && play && (
        <iframe title="music" className="pointer-events-none absolute h-0 w-0 opacity-0" allow="autoplay"
          src={`https://www.youtube.com/embed/${music.ytId}?autoplay=1&loop=1&playlist=${music.ytId}`} />
      )}
    </div>
  );
}
