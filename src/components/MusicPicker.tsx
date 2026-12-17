import { useEffect, useState } from "react";
import { Loader2, Music, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PostMusic, findYoutubeId, searchPrimegramMusic } from "@/lib/music";

export function MusicPicker({ value, onChange }: { value: PostMusic | null; onChange: (m: PostMusic | null) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PostMusic[]>([]);
  const [loading, setLoading] = useState(false);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchPrimegramMusic(q).then(setResults).finally(() => setLoading(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [q, open]);

  const choose = async (m: PostMusic) => {
    setChoosing(true);
    const ytId = m.url ? null : await findYoutubeId(m);
    setChoosing(false);
    onChange({ ...m, ytId });
    setOpen(false);
  };

  return (
    <>
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border p-2 text-sm">
          <Music className="h-4 w-4 text-primary" />
          <span className="min-w-0 flex-1 truncate">{value.title}{value.artist ? ` · ${value.artist}` : ""}</span>
          <button type="button" aria-label="Remove music" onClick={() => onChange(null)}><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Music className="mr-1 h-4 w-4" /> Add Primegram music
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Primegram music</DialogTitle></DialogHeader>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input autoFocus className="pl-8" placeholder="Search songs or artists" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="max-h-[50vh] space-y-1 overflow-y-auto">
            {(loading || choosing) && <Loader2 className="mx-auto my-3 h-5 w-5 animate-spin" />}
            {results.map((m, i) => (
              <button type="button" key={`${m.title}-${i}`} disabled={choosing} onClick={() => void choose(m)} className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-muted">
                {m.art ? <img src={m.art} alt="" className="h-10 w-10 rounded object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded bg-muted"><Music className="h-4 w-4" /></div>}
                <div className="min-w-0"><p className="truncate text-sm font-medium">{m.title}</p><p className="truncate text-xs text-muted-foreground">{m.artist}</p></div>
              </button>
            ))}
            {!loading && !results.length && <p className="py-6 text-center text-sm text-muted-foreground">No songs found.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
