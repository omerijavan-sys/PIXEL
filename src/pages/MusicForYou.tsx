import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2, Music, Pause, Play, RefreshCw, Shuffle, Sparkles } from "lucide-react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useMusicPlayer, type Track } from "@/contexts/MusicPlayerContext";
import { madeForYou, type MadeForYou, type Mix } from "@/lib/daily-mixes";
import { greeting } from "@/lib/greeting";
import { tr } from "@/lib/i18n";
import { toast } from "sonner";

/** A square of up to four covers, like a mix's cover. */
const Cover = ({ art, big }: { art: string[]; big?: boolean }) => (
  <div className={`grid shrink-0 overflow-hidden rounded-xl bg-primary/20 ${big ? "h-28 w-28" : "aspect-square w-full"} ${art.length >= 4 ? "grid-cols-2" : ""}`}>
    {art.length ? (art.length >= 4 ? art.slice(0, 4) : art.slice(0, 1)).map((src) => <img key={src} src={src} alt="" className="h-full w-full object-cover" loading="lazy" />)
      : <div className="flex h-full w-full items-center justify-center"><Music className="h-8 w-8 text-primary" /></div>}
  </div>
);

/** Made for you: a mix for this time of day ("Good morning" and so on) and daily mixes of what you play most. */
const MusicForYou = () => {
  const { currentTrack, setCurrentTrack, setQueue, isPlaying, togglePlayPause, setShuffle } = useMusicPlayer();
  const [data, setData] = useState<MadeForYou | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Mix | null>(null);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try { setData(await madeForYou(new Date(), fresh)); }
    catch { toast.error(tr("Couldn't load your mixes. Try again in a moment.")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const play = (mix: Mix, from?: Track, shuffle = false) => {
    if (!mix.tracks.length) return;
    setShuffle(shuffle ? "on" : "off");
    setQueue(mix.tracks);
    setCurrentTrack(from ?? mix.tracks[0]);
  };

  if (open) {
    return (
      <div className="min-h-screen pb-32 relative z-10">
        <Header />
        <main className="container mx-auto max-w-2xl px-4 py-6">
          <Button variant="ghost" size="sm" className="mb-4" onClick={() => setOpen(null)}><ArrowLeft className="me-1 h-4 w-4" /> {tr("Made for you")}</Button>
          <div className="mb-5 flex items-center gap-4">
            <Cover art={open.art} big />
            <div className="min-w-0">
              <h1 className="text-2xl font-bold">{open.title}</h1>
              <p className="text-sm text-muted-foreground">{open.about}</p>
              <p className="text-xs text-muted-foreground">{tr("{count} songs", { count: open.tracks.length })}</p>
            </div>
          </div>
          <div className="mb-5 flex gap-2">
            <Button onClick={() => play(open)}><Play className="me-2 h-4 w-4" /> {tr("Play")}</Button>
            <Button variant="outline" onClick={() => play(open, undefined, true)}><Shuffle className="me-2 h-4 w-4" /> {tr("Shuffle")}</Button>
          </div>
          <div className="space-y-2">
            {open.tracks.map((t, i) => {
              const active = currentTrack?.id === t.id;
              return (
                <Card key={t.id} className={`cursor-pointer hover:bg-accent/10 ${active ? "ring-1 ring-primary" : ""}`} onClick={() => (active ? togglePlayPause() : play(open, t))}>
                  <CardContent className="flex items-center gap-3 p-3">
                    <span className="w-6 text-end text-sm font-bold text-muted-foreground">{i + 1}</span>
                    {t.albumArt ? <img src={t.albumArt} alt="" className="h-11 w-11 rounded object-cover" loading="lazy" /> : <Music className="h-11 w-11 rounded bg-primary/10 p-2.5 text-primary" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{t.artist}</p>
                    </div>
                    {active && isPlaying ? <Pause className="h-5 w-5 text-primary" /> : <Play className="h-5 w-5 text-primary" />}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </main>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-32 relative z-10">
      <Header />
      <main className="container mx-auto max-w-2xl px-4 py-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <Link to="/music" className="mb-1 inline-flex items-center text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="me-1 h-3 w-3" /> {tr("Music Hub")}</Link>
            <h1 className="text-2xl font-bold">{greeting()}</h1>
            <p className="text-sm text-muted-foreground">{tr("Made for you")}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void load(true)} disabled={loading} aria-label={tr("Make new mixes")}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
        ) : data ? (
          <>
            <button onClick={() => setOpen(data.now)} className="mb-6 flex w-full items-center gap-4 rounded-3xl bg-gradient-to-br from-fuchsia-500/30 via-primary/25 to-cyan-400/25 p-4 text-start hover:opacity-90">
              <Cover art={data.now.art} big />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-primary"><Sparkles className="h-3.5 w-3.5" /> {tr("For right now")}</span>
                <span className="block text-xl font-bold">{data.now.title}</span>
                <span className="block text-sm text-muted-foreground">{data.now.about}</span>
              </span>
              <span role="button" tabIndex={0} aria-label={tr("Play {title}", { title: data.now.title })}
                onClick={(e) => { e.stopPropagation(); play(data.now); }}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Play className="h-6 w-6" />
              </span>
            </button>

            <h2 className="mb-1 text-lg font-semibold">{tr("Your daily mixes")}</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              {data.personal ? tr("Made from the artists you play most, new each day") : tr("Play a few songs and these turn into mixes of what you listen to most.")}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {data.daily.map((mix) => (
                <button key={mix.id} onClick={() => setOpen(mix)} className="rounded-2xl p-2 text-start hover:bg-accent/10">
                  <Cover art={mix.art} />
                  <p className="mt-2 truncate text-sm font-semibold">{mix.title}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{mix.about}</p>
                </button>
              ))}
            </div>
            <p className="mt-6 text-center text-[11px] text-muted-foreground">{tr("What you play is kept on this phone only, to make these mixes.")}</p>
          </>
        ) : null}
      </main>
      <BottomNav />
    </div>
  );
};

export default MusicForYou;
