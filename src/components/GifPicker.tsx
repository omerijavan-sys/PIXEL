import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";
import { gifWithSize } from "@/lib/gif";

type Gif = { id: string; url: string; preview: string; width?: number; height?: number };

/** GIF search through Primegram X's gif-search function (trending until you type). */
export function GifPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (url: string) => void }) {
  const [q, setQ] = useState("");
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const t = window.setTimeout(async () => {
      const { data, error } = await db.functions.invoke("gif-search", { body: { q: q.trim(), limit: 24 } });
      if (!active) return;
      if (error) console.error("[gif] search failed", error);
      setGifs(((data as { gifs?: Gif[] } | null)?.gifs ?? []));
      setLoading(false);
    }, 300);
    return () => { active = false; window.clearTimeout(t); };
  }, [q, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-950 text-white">
        <DialogHeader><DialogTitle>{tr("Choose a GIF")}</DialogTitle></DialogHeader>
        <div className="relative">
          <Search className="absolute start-2 z-10 top-2.5 h-4 w-4 text-zinc-400" />
          <Input autoFocus className="ps-8" placeholder={tr("Search GIFs")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-h-[55vh] columns-2 gap-2 overflow-y-auto">
          {loading && <Loader2 className="mx-auto my-4 h-5 w-5 animate-spin" />}
          {gifs.map((g) => (
            <button key={g.id} type="button" onClick={() => { onPick(gifWithSize(g.url, g.width, g.height)); onOpenChange(false); }}
              style={{ aspectRatio: g.width && g.height ? `${g.width} / ${g.height}` : "1 / 1" }}
              className="mb-2 block w-full break-inside-avoid overflow-hidden rounded-lg bg-zinc-900">
              <img src={g.preview || g.url} alt="" loading="lazy" className="block h-full w-full object-cover" />
            </button>
          ))}
          {!loading && !gifs.length && <p className="py-6 text-center text-sm text-zinc-400">{tr("No GIFs found.")}</p>}
        </div>
        <p className="text-center text-[10px] text-zinc-500">{tr("Powered by GIPHY")}</p>
      </DialogContent>
    </Dialog>
  );
}
