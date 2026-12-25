import { ImageIcon, Play } from "lucide-react";
import { tr } from "@/lib/i18n";

/** PIXEL Lite's stand-in for a photo or video that hasn't been downloaded yet. One tap loads it. */
export function TapToLoad({ kind, onLoad, className = "" }: { kind: "photo" | "video"; onLoad: () => void; className?: string }) {
  const Icon = kind === "video" ? Play : ImageIcon;
  return (
    <button
      type="button"
      onClick={(event) => { event.stopPropagation(); onLoad(); }}
      className={`absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-900 text-zinc-300 ${className}`}
      aria-label={kind === "video" ? tr("Play video") : tr("Load photo")}
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10">
        <Icon className="h-7 w-7" />
      </span>
      <span className="text-sm font-medium">{kind === "video" ? tr("Tap to play video") : tr("Tap to load photo")}</span>
      <span className="text-xs text-zinc-500">{tr("Data saver is on")}</span>
    </button>
  );
}
