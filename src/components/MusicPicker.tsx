import { useEffect, useState } from "react";
import { Loader2, Music, Scissors, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { MusicPlayback, DEFAULT_CLIP } from "@/components/MusicPlayback";
import { PostMusic, findYoutubeId, formatDuration, searchPrimegramMusic } from "@/lib/music";
import { tr } from "@/lib/i18n";

/** Spotify's mark, drawn small next to Spotify results. */
export const SpotifyMark = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#1DB954" />
    <path d="M6.5 9.3c3.6-1 7.6-.7 11 1M7.2 12.4c3-.8 6.2-.5 9 .9M7.8 15.3c2.4-.6 4.8-.4 7 .7" stroke="#000" strokeWidth="1.6" strokeLinecap="round" fill="none" />
  </svg>
);

/** Pick which part of the song plays: where it starts and how long the clip loops. Previews live. */
export function MusicTrimPanel({ music, onChange, onDone }: { music: PostMusic; onChange: (m: PostMusic) => void; onDone: () => void }) {
  const total = Math.max(15, music.duration ?? 180);
  const len = music.len ?? DEFAULT_CLIP;
  const start = Math.min(music.start ?? 0, Math.max(0, total - len));
  const [draft, setDraft] = useState({ start, len });
  const [committed, setCommitted] = useState(draft);
  useEffect(() => { const t = window.setTimeout(() => setCommitted(draft), 400); return () => window.clearTimeout(t); }, [draft]);
  const fmt = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;
  const maxStart = Math.max(0, total - draft.len);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {music.art ? <img src={music.art} alt="" className="h-14 w-14 rounded object-cover" /> : <div className="flex h-14 w-14 items-center justify-center rounded bg-zinc-800"><Music className="h-5 w-5" /></div>}
        <div className="min-w-0"><p className="truncate font-semibold">{music.title}</p><p className="truncate text-sm text-zinc-400">{music.artist}</p></div>
      </div>
      <MusicPlayback music={{ ...music, ...committed }} play />
      <div>
        <p className="mb-2 flex justify-between text-xs text-zinc-400"><span>{tr("Start at {fmt}", { fmt: fmt(draft.start) })}</span><span>{tr("Plays until {fmt}", { fmt: fmt(Math.min(total, draft.start + draft.len)) })}</span></p>
        <Slider min={0} max={maxStart || 1} step={1} value={[Math.min(draft.start, maxStart)]} onValueChange={([v]) => setDraft((d) => ({ ...d, start: v }))} disabled={!maxStart} />
      </div>
      <div>
        <p className="mb-2 text-xs text-zinc-400">{tr("Length")}</p>
        <div className="flex gap-2">
          {[10, 15, 20, 30, 45, 60].filter((n) => n <= total).map((n) => (
            <button type="button" key={n} onClick={() => setDraft((d) => ({ ...d, len: n, start: Math.min(d.start, Math.max(0, total - n)) }))}
              className={`flex-1 rounded-full py-1.5 text-sm ${draft.len === n ? "bg-primary text-primary-foreground" : "bg-zinc-800"}`}>{n}s</button>
          ))}
        </div>
      </div>
      <Button className="w-full" onClick={() => { onChange({ ...music, ...draft }); onDone(); }}>{tr("Done")}</Button>
    </div>
  );
}

/** Re-open the trim step for a song that is already chosen. */
export function MusicTrimDialog({ music, open, onOpenChange, onChange }: { music: PostMusic; open: boolean; onOpenChange: (o: boolean) => void; onChange: (m: PostMusic) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-950 text-white">
        <DialogHeader><DialogTitle>{tr("Trim song")}</DialogTitle></DialogHeader>
        {open && <MusicTrimPanel music={music} onChange={onChange} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/** Song search: Spotify (popular tracks before you type), then Primegram X uploads. */
export function MusicSearchDialog({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (m: PostMusic) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PostMusic[]>([]);
  const [loading, setLoading] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [staged, setStaged] = useState<PostMusic | null>(null);

  useEffect(() => {
    if (!open) return;
    setStaged(null);
    let active = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchPrimegramMusic(q).then((r) => { if (active) setResults(r); }).finally(() => { if (active) setLoading(false); });
    }, 350);
    return () => { active = false; window.clearTimeout(t); };
  }, [q, open]);

  const choose = async (m: PostMusic) => {
    setChoosing(true);
    const ytId = m.url ? null : await findYoutubeId(m);
    setChoosing(false);
    setStaged({ ...m, ytId, start: 0, len: DEFAULT_CLIP });
  };

  const spotify = results.filter((m) => m.source === "spotify");
  const own = results.filter((m) => m.source !== "spotify");
  const row = (m: PostMusic, i: number) => (
    <button type="button" key={`${m.spotifyId ?? m.title}-${i}`} disabled={choosing} onClick={() => void choose(m)} className="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-muted">
      {m.art ? <img src={m.art} alt="" className="h-11 w-11 rounded object-cover" /> : <div className="flex h-11 w-11 items-center justify-center rounded bg-muted"><Music className="h-4 w-4" /></div>}
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.title}</p><p className="truncate text-xs text-muted-foreground">{m.artist}</p></div>
      <span className="text-xs text-muted-foreground">{formatDuration(m.duration)}</span>
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-950 text-white">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><SpotifyMark className="h-5 w-5" /> {staged ? tr("Trim song") : tr("Music")}</DialogTitle></DialogHeader>
        {staged ? (
          <div className="space-y-2">
            <MusicTrimPanel music={staged} onChange={(m) => { onPick(m); }} onDone={() => onOpenChange(false)} />
            <button type="button" className="w-full text-center text-sm text-zinc-400" onClick={() => setStaged(null)}>{tr("Choose a different song")}</button>
          </div>
        ) : (<>
        <div className="relative">
          <Search className="absolute start-2 z-10 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input autoFocus className="ps-8" placeholder={tr("Search Spotify songs or artists")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-h-[55vh] space-y-1 overflow-y-auto">
          {(loading || choosing) && <Loader2 className="mx-auto my-3 h-5 w-5 animate-spin" />}
          {spotify.length > 0 && <p className="flex items-center gap-1.5 px-2 pt-1 text-xs font-semibold text-muted-foreground"><SpotifyMark /> {q.trim() ? "Spotify" : tr("Popular on Spotify")}</p>}
          {spotify.map(row)}
          {own.length > 0 && <p className="px-2 pt-3 text-xs font-semibold text-muted-foreground">{tr("Uploaded to Primegram")}</p>}
          {own.map(row)}
          {!loading && !results.length && <p className="py-6 text-center text-sm text-muted-foreground">{tr("No songs found.")}</p>}
        </div>
        </>)}
      </DialogContent>
    </Dialog>
  );
}

export function MusicPicker({ value, onChange }: { value: PostMusic | null; onChange: (m: PostMusic | null) => void }) {
  const [open, setOpen] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  return (
    <>
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border p-2 text-sm">
          {value.art ? <img src={value.art} alt="" className="h-8 w-8 rounded object-cover" /> : <Music className="h-4 w-4 text-primary" />}
          <span className="min-w-0 flex-1 truncate">{value.title}{value.artist ? ` · ${value.artist}` : ""}</span>
          {value.source === "spotify" && <SpotifyMark />}
          <button type="button" aria-label={tr("Trim song")} onClick={() => setTrimOpen(true)}><Scissors className="h-4 w-4" /></button>
          <button type="button" aria-label={tr("Remove music")} onClick={() => onChange(null)}><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Music className="me-1 h-4 w-4" /> {tr("Add music")}
        </Button>
      )}
      <MusicSearchDialog open={open} onOpenChange={setOpen} onPick={onChange} />
      {value && <MusicTrimDialog music={value} open={trimOpen} onOpenChange={setTrimOpen} onChange={onChange} />}
    </>
  );
}
