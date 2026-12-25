import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ProtectedVideo } from "@/components/ProtectedMedia";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { db, errMessage } from "@/lib/db";
import { createSeries, looseVideos, placeVideo, SERIES_ABOUT_MAX, SERIES_TITLE_MAX, type Series, type ViewerVideo } from "@/lib/series";
import { IS_LITE } from "@/lib/lite";
import { tr } from "@/lib/i18n";

/** Starts a series, or changes the name and description of one. */
export function SeriesForm({ userId, series, onClose, onSaved }: { userId: string; series?: Series; onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(series?.title ?? "");
  const [about, setAbout] = useState(series?.about ?? "");
  const [saving, setSaving] = useState(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    try {
      let id = series?.id;
      if (id) {
        const { error } = await db.from("video_series").update({ title: title.trim(), about: about.trim() }).eq("id", id);
        if (error) throw error;
      } else id = await createSeries(userId, title, about);
      onSaved(id!);
    } catch (error) {
      console.error("[series] Could not save", error);
      toast.error(errMessage(error));
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{series ? tr("Edit series") : tr("Start a new series")}</DialogTitle>
          <DialogDescription>{tr("People watch the episodes in order, one after the other.")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void save(event)} className="space-y-3">
          <Input value={title} maxLength={SERIES_TITLE_MAX} required autoFocus onChange={(event) => setTitle(event.target.value)} placeholder={tr("Name of the series")} aria-label={tr("Name of the series")} />
          <Textarea value={about} maxLength={SERIES_ABOUT_MAX} onChange={(event) => setAbout(event.target.value)} placeholder={tr("What is it about? (optional)")} aria-label={tr("What is it about? (optional)")} />
          <Button type="submit" className="w-full" disabled={saving || !title.trim()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Save")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Adds videos you have already posted. They get their numbers in the order you pick them. */
export function AddEpisodes({ userId, seriesId, onClose, onAdded }: { userId: string; seriesId: string; onClose: () => void; onAdded: () => void }) {
  const [videos, setVideos] = useState<ViewerVideo[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let on = true;
    looseVideos(userId).then((found) => { if (on) setVideos(found); }, (error) => { console.error("[series] Could not load videos", error); toast.error(errMessage(error)); onClose(); });
    return () => { on = false; };
  }, [userId]);
  const add = async () => {
    setSaving(true);
    try {
      // One after the other, so the numbers follow the order they were picked in.
      for (const id of picked) await placeVideo(videos!.find((video) => video.id === id)!, seriesId);
    } catch (error) {
      console.error("[series] Could not add", error);
      toast.error(errMessage(error));
    }
    onAdded();
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[85dvh] max-w-lg flex-col">
        <DialogHeader>
          <DialogTitle>{tr("Add your videos")}</DialogTitle>
          <DialogDescription>{tr("Tap them in the order people should watch them.")}</DialogDescription>
        </DialogHeader>
        {!videos ? <Loader2 className="mx-auto my-10 h-8 w-8 animate-spin" /> : !videos.length ? <p className="py-10 text-center text-sm text-muted-foreground">{tr("All your videos are in a series already, or you haven't posted any.")}</p> : (
          <div className="grid min-h-0 flex-1 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-4">
            {videos.map((video) => {
              const place = picked.indexOf(video.id) + 1;
              return (
                <button key={video.id} type="button" disabled={saving} aria-pressed={!!place} aria-label={video.caption || tr("Video from {date}", { date: new Date(video.created_at).toLocaleDateString() })}
                  onClick={() => setPicked((now) => place ? now.filter((id) => id !== video.id) : [...now, video.id])}
                  className={`relative aspect-[3/4] overflow-hidden rounded-lg bg-muted ${place ? "ring-4 ring-inset ring-primary" : ""}`}>
                  {!IS_LITE && <ProtectedVideo src={video.video_url!} bucket={video.kind === "reel" ? "reels" : "posts"} muted playsInline preload="metadata" className={`h-full w-full object-cover ${place ? "opacity-60" : ""}`} />}
                  {video.caption && <span className="absolute inset-x-0 bottom-0 line-clamp-2 bg-black/60 p-1 text-start text-[11px] leading-tight text-white">{video.caption}</span>}
                  {!!place && <span className="absolute start-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground">{place}</span>}
                </button>
              );
            })}
          </div>
        )}
        {!!videos?.length && <Button disabled={!picked.length || saving} onClick={() => void add()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Add to the series")}</Button>}
      </DialogContent>
    </Dialog>
  );
}
