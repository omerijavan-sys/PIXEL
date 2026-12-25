import { useRef, useState } from "react";
import { Download, FileText, Pause, Play } from "lucide-react";
import { IS_LITE } from "@/lib/lite";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { MEDIA_BASE } from "@/lib/media-storage";
import { fileSize, readFile } from "@/lib/messages";
import { tr } from "@/lib/i18n";
import { gifBox, gifRatio } from "@/lib/gif";

/** A GIF at its own shape. Older GIF messages don't carry their shape, so they take it once they load. */
const GifMessage = ({ url }: { url: string }) => {
  const [loaded, setLoaded] = useState<number | null>(null);
  const ratio = gifRatio(url) ?? loaded ?? 4 / 3;
  return (
    <img src={url} alt={tr("GIF")} loading="lazy" style={gifBox(ratio)} className="block h-auto max-w-none rounded-xl bg-white/5 object-contain"
      onLoad={(event) => { const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight) setLoaded(Math.min(4, Math.max(0.25, image.naturalWidth / image.naturalHeight))); }} />
  );
};

/** What a message shows: its text, or the photo, video, GIF or voice note or document stored as "[kind]link". */
export const MessageContent = ({ content, own }: { content: string; own: boolean }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const mediaUrl = content.startsWith("[image]") || content.startsWith("[video]")
    ? content.slice(7)
    : content.startsWith("[voice]")
      ? content.slice(7).split("|")[0]
      : null;
  const { url: securedMediaUrl } = useStorageObjectUrl(mediaUrl, "posts");

  if (content.startsWith("[gif]")) {
    return <GifMessage url={content.slice(5)} />;
  }
  if (content.startsWith("[image]")) {
    return <img src={securedMediaUrl ?? undefined} alt="" className="rounded-xl max-w-full max-h-80 object-cover" loading="lazy" />;
  }
  if (content.startsWith("[video]")) {
    return (
      <video src={securedMediaUrl ?? undefined} controls playsInline preload={IS_LITE ? "none" : "metadata"} className="rounded-xl max-w-full max-h-80" />
    );
  }
  if (content.startsWith("[voice]")) {
    const rest = content.slice(7);
    const [, durStr] = rest.split("|");
    const duration = parseInt(durStr || "0", 10);
    const toggle = () => {
      const a = audioRef.current;
      if (!a) return;
      if (a.paused) { a.play(); setPlaying(true); } else { a.pause(); setPlaying(false); }
    };
    return (
      <div className="flex items-center gap-2 min-w-[160px]">
        <button
          onClick={toggle}
          className={`h-9 w-9 rounded-full flex items-center justify-center ${own ? "bg-primary-foreground/20" : "bg-foreground/10"}`}
          aria-label={playing ? tr("Pause voice note") : tr("Play voice note")}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <div className="flex-1">
          <div className="h-1 rounded-full bg-current opacity-30" />
          <p className="text-[11px] opacity-70 mt-1">{tr("Voice • {duration}s", { duration })}</p>
        </div>
        <audio ref={audioRef} src={securedMediaUrl ?? undefined} onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} preload="metadata" />
      </div>
    );
  }
  const file = readFile(content);
  if (file) {
    const card = <>
      <FileText className="h-8 w-8 shrink-0" />
      <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words text-sm font-medium">{file.name}</span><span className="text-[11px] opacity-70">{fileSize(file.size)}</span></span>
    </>;
    // Only PIXEL's own files are opened; anything else in a link's place is just shown.
    if (!file.url.startsWith(`${MEDIA_BASE}/m/`)) return <div className="flex w-60 max-w-full items-center gap-3">{card}</div>;
    return <a href={`${file.url}?name=${encodeURIComponent(file.name)}`} target="_blank" rel="noopener noreferrer" aria-label={tr("Download {name}", { name: file.name })} className="flex w-60 max-w-full items-center gap-3">{card}<Download className="h-4 w-4 shrink-0 opacity-70" /></a>;
  }
  return <p className="text-sm whitespace-pre-wrap break-words">{content}</p>;
};

/** For a chat's `onLoadCapture`: a photo that loads near the end makes the chat longer, so stay at its newest message. */
export const keepAtEnd = (event: React.SyntheticEvent<HTMLElement>) => {
  const thread = event.currentTarget;
  if (thread.scrollHeight - thread.scrollTop - thread.clientHeight < (event.target as HTMLElement).clientHeight + 120) thread.scrollTop = thread.scrollHeight;
};
