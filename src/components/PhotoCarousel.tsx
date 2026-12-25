import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { IS_LITE } from "@/lib/lite";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { tr } from "@/lib/i18n";

function Slide({ src, alt, load }: { src: string; alt: string; load: boolean }) {
  const { url } = useStorageObjectUrl(src, "posts", load);
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center">
      {failed ? <span className="flex flex-col items-center gap-2 text-sm text-zinc-400"><ImageOff className="h-8 w-8" />{tr("Photo unavailable")}</span>
        : url && <img src={url} alt={alt} onError={() => setFailed(true)} className="h-full w-full object-cover" />}
    </div>
  );
}

/** A post's photos: swipe on a phone, arrows on a computer. Fills its container. */
export function PhotoCarousel({ photos, alt }: { photos: string[]; alt: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const onScroll = () => {
    const el = track.current;
    if (!el?.clientWidth) return;
    const next = Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    setAt(next);
    setFurthest((far) => Math.max(far, next));
  };
  const go = (index: number) => track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: "smooth" });
  const arrow = "absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 sm:flex";
  return (
    <div dir="ltr" role="group" aria-roledescription={tr("carousel")} aria-label={tr("{count} photos", { count: photos.length })} className="absolute inset-0">
      <div ref={track} onScroll={onScroll} tabIndex={0} aria-label={tr("Swipe through the photos")} className="scrollbar-hide flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
        {photos.map((src, index) => <Slide key={src} src={src} alt={tr("{alt}, photo {index} of {count}", { alt, index: index + 1, count: photos.length })} load={index <= furthest + (IS_LITE ? 0 : 1)} />)}
      </div>
      <span aria-live="polite" className="absolute end-3 top-3 z-10 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">{at + 1}/{photos.length}</span>
      {at > 0 && <button type="button" aria-label={tr("Previous photo")} onClick={() => go(at - 1)} className={`${arrow} start-3`}><ChevronLeft className="h-5 w-5" /></button>}
      {at < photos.length - 1 && <button type="button" aria-label={tr("Next photo")} onClick={() => go(at + 1)} className={`${arrow} end-3`}><ChevronRight className="h-5 w-5" /></button>}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center gap-1.5">
        {photos.map((src, index) => <span key={src} className={`h-1.5 rounded-full shadow transition-all ${index === at ? "w-4 bg-white" : "w-1.5 bg-white/50"}`} />)}
      </div>
    </div>
  );
}
