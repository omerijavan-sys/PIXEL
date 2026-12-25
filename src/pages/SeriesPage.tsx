import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Flag, ListVideo, Loader2, Pencil, Play, Plus, Share2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Empty, PageLayout } from "@/components/PageLayout";
import { ProtectedVideo } from "@/components/ProtectedMedia";
import { ReportButton } from "@/components/ReportDialog";
import { AddEpisodes, SeriesForm } from "@/components/SeriesDialogs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { VideoViewer } from "@/components/VideoViewer";
import { useAuth } from "@/contexts/AuthContext";
import { shareUrl } from "@/lib/app-url";
import { db, errMessage } from "@/lib/db";
import { IS_LITE } from "@/lib/lite";
import { loadSeries, placeVideo, type ViewerVideo } from "@/lib/series";
import { tr } from "@/lib/i18n";

/** A series with its episodes in order; a tap plays one full screen, and the next ones after it. */
export default function SeriesPage() {
  const { seriesId = "" } = useParams();
  const { user, loading: signingIn } = useAuth();
  const navigate = useNavigate();
  const [series, setSeries] = useState<Awaited<ReturnType<typeof loadSeries>> | undefined>();
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState<ViewerVideo | null>(null);
  const [dialog, setDialog] = useState<"edit" | "add" | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setFailed(false);
    try { setSeries(await loadSeries(seriesId)); } catch (error) { console.error("[series] Could not load", error); setFailed(true); }
  }, [seriesId]);
  useEffect(() => { if (!signingIn && !user) navigate(`/auth?next=${encodeURIComponent(`/series/${seriesId}`)}`); }, [signingIn, user, navigate, seriesId]);
  useEffect(() => { if (user) void load(); }, [user?.id, load]);
  const close = useCallback(() => setPlaying(null), []);

  const share = async () => {
    const url = shareUrl(`/series/${seriesId}`);
    try {
      if (navigator.share) return void await navigator.share({ title: series?.title, url });
    } catch (error) { if (error instanceof Error && error.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(url); toast.success(tr("Link copied!")); } catch { toast.error(tr("Couldn't share")); }
  };
  const takeOut = async (video: ViewerVideo) => {
    if (!window.confirm(tr("Take this video out of the series? It stays on your profile."))) return;
    setBusy(video.id);
    try { await placeVideo(video, null); await load(); } catch (error) { console.error("[series] Could not take out", error); toast.error(errMessage(error)); }
    setBusy("");
  };
  const end = async () => {
    if (!window.confirm(tr("Delete this series? Its videos stay on your profile."))) return;
    setBusy("series");
    const { error } = await db.from("video_series").delete().eq("id", seriesId);
    if (error) { console.error("[series] Could not delete", error); toast.error(errMessage(error)); setBusy(""); return; }
    toast.success(tr("Series deleted"));
    navigate(`/profile/${user!.id}`, { replace: true });
  };

  if (!series) return (
    <PageLayout title={tr("Series")}>
      {failed ? <Empty><p className="mb-3">{tr("Couldn't load this series.")}</p><Button variant="secondary" onClick={() => void load()}>{tr("Try again")}</Button></Empty>
        : series === null ? <Empty>{tr("This series isn't available.")}</Empty> : <Loader2 className="mx-auto my-16 h-8 w-8 animate-spin text-primary" aria-label={tr("Loading")} />}
    </PageLayout>
  );
  const mine = user?.id === series.user_id;
  const { episodes } = series;
  return (
    <PageLayout title={series.title}>
      <Card className="space-y-3 p-4">
        <Link to={`/profile/${series.user_id}`} className="flex w-fit items-center gap-2 text-sm font-semibold">
          <Avatar className="h-9 w-9"><AvatarImage src={series.profiles?.avatar_url ?? undefined} alt="" /><AvatarFallback>{series.profiles?.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
          &lrm;@{series.profiles?.username}
        </Link>
        {series.about && <p className="whitespace-pre-wrap break-words text-sm">{series.about}</p>}
        <p className="text-sm text-muted-foreground">{episodes.length === 1 ? tr("1 episode") : tr("{count} episodes", { count: episodes.length })}</p>
        <div className="flex flex-wrap gap-2">
          {episodes.length > 0 && <Button onClick={() => setPlaying(episodes[0])}><Play className="me-2 h-4 w-4 fill-current" />{tr("Watch from the start")}</Button>}
          {mine && <Button variant="secondary" onClick={() => setDialog("add")}><Plus className="me-2 h-4 w-4" />{tr("Add your videos")}</Button>}
          <Button variant="ghost" size="icon" aria-label={tr("Share")} onClick={() => void share()}><Share2 className="h-4 w-4" /></Button>
          {mine ? <>
            <Button variant="ghost" size="icon" aria-label={tr("Edit series")} onClick={() => setDialog("edit")}><Pencil className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label={tr("Delete series")} disabled={busy === "series"} onClick={() => void end()}><Trash2 className="h-4 w-4" /></Button>
          </> : <ReportButton type="series" id={series.id} ownerId={series.user_id} className="p-2.5 text-muted-foreground hover:text-foreground"><Flag className="h-4 w-4" /><span className="sr-only">{tr("Report")}</span></ReportButton>}
        </div>
      </Card>
      {!episodes.length && <Empty><ListVideo className="mx-auto mb-2 h-8 w-8" />{mine ? tr("No episodes yet. Add videos you have posted, or pick this series when you post a new one.") : tr("No episodes yet.")}</Empty>}
      <ol className="space-y-2">
        {episodes.map((video) => (
          <li key={video.id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-card pe-2">
            <button type="button" onClick={() => setPlaying(video)} className="flex min-w-0 flex-1 items-center gap-3 p-2 text-start">
              <span className="relative flex h-20 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                {!IS_LITE && <ProtectedVideo src={video.video_url!} bucket={video.kind === "reel" ? "reels" : "posts"} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />}
                <Play className="relative h-5 w-5 fill-white text-white drop-shadow" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{tr("Episode {number}", { number: video.episode ?? 1 })}</span>
                {video.caption && <span className="line-clamp-2 break-words text-sm text-muted-foreground">{video.caption}</span>}
              </span>
            </button>
            {mine && <Button variant="ghost" size="icon" disabled={!!busy} aria-label={tr("Take episode {number} out", { number: video.episode ?? 1 })} onClick={() => void takeOut(video)}>{busy === video.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}</Button>}
          </li>
        ))}
      </ol>
      {playing && <VideoViewer start={playing} episodes={episodes} onClose={close} />}
      {dialog === "edit" && <SeriesForm userId={series.user_id} series={series} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); void load(); }} />}
      {dialog === "add" && <AddEpisodes userId={series.user_id} seriesId={series.id} onClose={() => setDialog(null)} onAdded={() => { setDialog(null); void load(); }} />}
    </PageLayout>
  );
}
