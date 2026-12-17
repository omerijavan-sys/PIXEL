import { useEffect, useState } from "react";
import { Loader2, Music, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PostMusic, findYoutubeId, formatDuration, searchPrimegramMusic } from "@/lib/music";

/** Spotify's mark, drawn small next to Spotify results. */
export const SpotifyMark = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#1DB954" />
    <path d="M6.5 9.3c3.6-1 7.6-.7 11 1M7.2 12.4c3-.8 6.2-.5 9 .9M7.8 15.3c2.4-.6 4.8-.4 7 .7" stroke="#000" strokeWidth="1.6" strokeLinecap="round" fill="none" />
  </svg>
);

/** Song search: Spotify (popular tracks before you type), then Primegram X uploads. */
export function MusicSearchDialog({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (m: PostMusic) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PostMusic[]>([]);
  const [loading, setLoading] = useState(false);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (!open) return;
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
    onPick({ ...m, ytId });
    onOpenChange(false);
  };

  const spotify = results.filter((m) => m.source === "spotify");
  const own = results.filter((m) => m.source !== "spotify");
  const row = (m: PostMusic, i: number) => (
    <button type="button" key={`${m.spotifyId ?? m.title}-${i}`} disabled={choosing} onClick={() => void choose(m)} className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-muted">
      {m.art ? <img src={m.art} alt="" className="h-11 w-11 rounded object-cover" /> : <div className="flex h-11 w-11 items-center justify-center rounded bg-muted"><Music className="h-4 w-4" /></div>}
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.title}</p><p className="truncate text-xs text-muted-foreground">{m.artist}</p></div>
      <span className="text-xs text-muted-foreground">{formatDuration(m.duration)}</span>
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-950 text-white">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><SpotifyMark className="h-5 w-5" /> Music</DialogTitle></DialogHeader>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input autoFocus className="pl-8" placeholder="Search Spotify songs or artists" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-h-[55vh] space-y-1 overflow-y-auto">
          {(loading || choosing) && <Loader2 className="mx-auto my-3 h-5 w-5 animate-spin" />}
          {spotify.length > 0 && <p className="flex items-center gap-1.5 px-2 pt-1 text-xs font-semibold text-muted-foreground"><SpotifyMark /> {q.trim() ? "Spotify" : "Popular on Spotify"}</p>}
          {spotify.map(row)}
          {own.length > 0 && <p className="px-2 pt-3 text-xs font-semibold text-muted-foreground">Uploaded to Primegram</p>}
          {own.map(row)}
          {!loading && !results.length && <p className="py-6 text-center text-sm text-muted-foreground">No songs found.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MusicPicker({ value, onChange }: { value: PostMusic | null; onChange: (m: PostMusic | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border p-2 text-sm">
          {value.art ? <img src={value.art} alt="" className="h-8 w-8 rounded object-cover" /> : <Music className="h-4 w-4 text-primary" />}
          <span className="min-w-0 flex-1 truncate">{value.title}{value.artist ? ` · ${value.artist}` : ""}</span>
          {value.source === "spotify" && <SpotifyMark />}
          <button type="button" aria-label="Remove music" onClick={() => onChange(null)}><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Music className="mr-1 h-4 w-4" /> Add music
        </Button>
      )}
      <MusicSearchDialog open={open} onOpenChange={setOpen} onPick={onChange} />
    </>
  );
}
