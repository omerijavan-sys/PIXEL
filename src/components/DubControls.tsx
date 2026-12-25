import { useEffect, useState, type RefObject } from "react";
import { Check, Languages, Loader2, Search, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDub } from "@/hooks/useDub";
import { dubLanguage, type DubKind } from "@/lib/dub";
import { LANGUAGES, searchLanguages } from "@/lib/languages";
import { bestTag, voiceTags } from "@/lib/speaker";
import { language, tr } from "@/lib/i18n";

/** Which language to hear a video in. The ones this device can say come first. */
function DubDialog({ current, onChoose, onStop, onClose }: { current: string | null; onChoose: (code: string) => void; onStop: () => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<string[] | null>(null);
  useEffect(() => { let on = true; void voiceTags().then((found) => { if (on) setTags(found); }); return () => { on = false; }; }, []);
  const first = [...new Set([dubLanguage(), language, "en", "sw"])];
  const spoken = (code: string) => !!tags && !!bestTag(code, tags);
  const others = Object.keys(LANGUAGES).filter((code) => !first.includes(code))
    .sort((a, b) => Number(spoken(b)) - Number(spoken(a)) || LANGUAGES[a].english.localeCompare(LANGUAGES[b].english));
  const found = searchLanguages(query, [...first, ...others]);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      {/* Above the full-screen video. */}
      <DialogContent className="z-[110] flex max-h-[80dvh] flex-col gap-3 p-0 pt-5" onEscapeKeyDown={(event) => event.stopPropagation()}>
        <DialogHeader className="px-5 pe-10 text-start">
          <DialogTitle>{tr("Hear this video in…")}</DialogTitle>
          <DialogDescription>{tr("Your device reads the translation aloud, with subtitles. It is made by computer, so some words may be off.")}</DialogDescription>
        </DialogHeader>
        {current && <Button variant="secondary" className="mx-5" onClick={() => { onStop(); onClose(); }}><Volume2 className="me-2 h-4 w-4" />{tr("Original voice")}</Button>}
        <div className="relative mx-5">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Search languages")} aria-label={tr("Search languages")} className="ps-9" />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {found.map((code) => (
            <li key={code}>
              <button type="button" aria-current={code === current || undefined} onClick={() => { onChoose(code); onClose(); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start hover:bg-muted">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium"><bdi lang={code}>{LANGUAGES[code].name}</bdi></span>
                  <span className="block truncate text-xs text-muted-foreground"><bdi lang="en">{LANGUAGES[code].english}</bdi>{tags && !spoken(code) && ` · ${tr("Subtitles only")}`}</span>
                </span>
                {code === current && <Check className="h-5 w-5 text-primary" />}
              </button>
            </li>
          ))}
          {!found.length && <li className="p-6 text-center text-sm text-muted-foreground">{tr("No language like that")}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** The dub button of a video, and the subtitles over it. Give both their place with the class names. */
export function DubControls({ videoRef, kind, id, series, active, muted, buttonClass, wordsClass, onSound }: {
  videoRef: RefObject<HTMLVideoElement>; kind: DubKind; id: string; series?: string | null; active: boolean; muted: boolean;
  buttonClass: string; wordsClass: string;
  /** Called when a dub is chosen, to turn the sound on. */
  onSound: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { lang, loading, start, stop, words } = useDub(videoRef, { kind, id, series }, active, muted);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={lang ? tr("Dubbed in {language}", { language: LANGUAGES[lang].name }) : tr("Hear it in another language")} aria-busy={loading}
        className={`flex h-10 min-w-10 items-center justify-center gap-1 rounded-full bg-black/60 text-white ${lang ? "px-3 ring-1 ring-white/60" : ""} ${buttonClass}`}>
        {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Languages className="h-5 w-5" />}
        {lang && <span className="text-xs font-semibold uppercase">{lang}</span>}
      </button>
      {words && lang && (
        <p lang={lang} dir="auto" className={`pointer-events-none mx-auto w-fit max-w-[90%] rounded-lg bg-black/75 px-3 py-1.5 text-center text-base font-medium leading-snug text-white ${wordsClass}`}>{words}</p>
      )}
      {loading && <p role="status" className={`pointer-events-none mx-auto w-fit max-w-[90%] rounded-lg bg-black/75 px-3 py-1.5 text-center text-sm text-white ${wordsClass}`}>{tr("Dubbing the voice…")}</p>}
      {open && <DubDialog current={lang} onClose={() => setOpen(false)} onStop={stop} onChoose={(code) => { onSound(); void start(code); }} />}
    </>
  );
}
