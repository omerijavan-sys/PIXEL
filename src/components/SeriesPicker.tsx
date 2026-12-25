import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ListVideo } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { SERIES_TITLE_MAX, seriesOf, type SeriesInList, type SeriesPick } from "@/lib/series";
import { tr } from "@/lib/i18n";

/** While posting a video: make it an episode of one of your series, or of a new one. */
export function SeriesPicker({ value, onChange }: { value: SeriesPick; onChange: (pick: SeriesPick) => void }) {
  const { user } = useAuth();
  const [mine, setMine] = useState<SeriesInList[]>([]);
  useEffect(() => {
    if (!user) return;
    let on = true;
    seriesOf(user.id).then((list) => { if (on) setMine(list); }, (error) => console.error("[series] Could not load yours", error));
    return () => { on = false; };
  }, [user?.id]);
  const picked = value && "id" in value ? mine.find((series) => series.id === value.id) : undefined;
  return (
    <div className="space-y-2 rounded-lg border border-white/10 p-3">
      <p className="flex items-center gap-2 text-sm font-medium"><ListVideo className="h-4 w-4" />{tr("Series")}</p>
      <Select value={!value ? "none" : "id" in value ? value.id : "new"} onValueChange={(next) => onChange(next === "none" ? null : next === "new" ? { title: "" } : { id: next })}>
        <SelectTrigger aria-label={tr("Series")}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{tr("Not part of a series")}</SelectItem>
          {mine.map((series) => <SelectItem key={series.id} value={series.id}><bdi>{series.title}</bdi></SelectItem>)}
          <SelectItem value="new">{tr("Start a new series")}</SelectItem>
        </SelectContent>
      </Select>
      {value && "title" in value && <Input value={value.title} maxLength={SERIES_TITLE_MAX} onChange={(event) => onChange({ title: event.target.value })} placeholder={tr("Name of the series")} aria-label={tr("Name of the series")} />}
      {value && <p className="text-xs text-muted-foreground">{!picked ? tr("This video becomes episode 1.") : picked.count ? tr("This video becomes the next episode.") : tr("This video becomes episode 1.")}</p>}
    </div>
  );
}

/** "Episode 3 · Name of the series", linking to the whole series. */
export function SeriesChip({ video, className = "" }: { video: { series_id?: string | null; episode?: number | null; video_series?: { title: string } | null }; className?: string }) {
  if (!video.series_id || !video.video_series) return null;
  return (
    <Link to={`/series/${video.series_id}`} className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${className}`}>
      <ListVideo className="h-3.5 w-3.5 shrink-0" />
      <span className="shrink-0">{tr("Episode {number}", { number: video.episode ?? 1 })}</span>
      <span aria-hidden="true">·</span><bdi className="truncate">{video.video_series.title}</bdi>
    </Link>
  );
}
