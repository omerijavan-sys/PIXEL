import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, History, Loader2, Play, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ReportButton } from "@/components/ReportDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deleteMyContent } from "@/lib/delete-content";
import { formatDistanceToNow } from "date-fns";
import { tr, trText } from "@/lib/i18n";
import type { LiveRecording } from "@/lib/live-recorder";
import { chatSoFar, clock, loadReplayChat, loadReplays, shareReplay, type LiveReplay } from "@/lib/live-replays";
import { IS_LITE } from "@/lib/lite";
import { fileSize } from "@/lib/messages";
import { removeUploads } from "@/lib/upload-photos";

/** A film from a phone's recorder may not say how long it is until it has been read to the end once. */
function RecordedVideo({ src, ...rest }: React.VideoHTMLAttributes<HTMLVideoElement> & { src: string }) {
  return (
    <video {...rest} src={src} controls playsInline
      onLoadedMetadata={(event) => {
        const video = event.currentTarget;
        if (Number.isFinite(video.duration)) return;
        const back = () => { video.removeEventListener("durationchange", back); video.currentTime = 0; };
        video.addEventListener("durationchange", back);
        video.currentTime = 1e7;
      }} />
  );
}

/** Straight after a Live: share it as a replay, or let it go. */
export function SaveReplay({ userId, recording, onDone }: { userId: string; recording: LiveRecording; onDone: () => void }) {
  const client = useQueryClient();
  const [part, setPart] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const links = useRef<string[]>([]);
  const preview = useMemo(() => URL.createObjectURL(recording.parts[0].blob), [recording]);
  useEffect(() => () => URL.revokeObjectURL(preview), [preview]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const share = async () => {
    try {
      await shareReplay(userId, recording, links.current, setPart);
      toast.success(tr("Your replay is ready to watch"));
      void client.invalidateQueries({ queryKey: ["live-replays"] });
      onDone();
    } catch (error) {
      console.error("[live-replay] Could not share", error);
      toast.error(trText((error as { message?: string })?.message) || tr("Couldn't share the replay. Try again."));
    } finally { setPart(0); }
  };
  const drop = () => { removeUploads(links.current); onDone(); };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open && !part) setLeaving(true); }}>
        <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("Share a replay?")}</DialogTitle>
            <DialogDescription>{tr("People who follow you can watch it later, with the chat. You can delete it whenever you like.")}</DialogDescription>
          </DialogHeader>
          <RecordedVideo src={preview} className="aspect-video w-full rounded-lg bg-black object-contain" />
          <p className="text-sm text-muted-foreground">
            {tr("{length} long · {size} to upload", { length: clock(recording.seconds), size: fileSize(recording.bytes) })}
            {recording.cut && <> · {tr("Only the first hour was recorded")}</>}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button className="flex-1" disabled={!!part} onClick={() => void share()}>
              {part ? <><Loader2 className="me-2 h-4 w-4 animate-spin" />{recording.parts.length > 1 ? tr("Uploading {number} of {count}…", { number: part, count: recording.parts.length }) : tr("Uploading…")}</> : tr("Share replay")}
            </Button>
            <Button className="flex-1" variant="outline" disabled={!!part} onClick={() => setLeaving(true)}>{tr("Don't keep it")}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Delete this recording?")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("It's only on this device, so you can't get it back.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Go back")}</AlertDialogCancel>
            <AlertDialogAction onClick={drop}>{tr("Delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** The film, one part after the other, with the chat keeping up beside it. */
export function ReplayPlayer({ replay, userId, onClose, onDeleted }: { replay: LiveReplay; userId: string; onClose: () => void; onDeleted: () => void }) {
  const [part, setPart] = useState(0);
  const [at, setAt] = useState(0);
  const [asking, setAsking] = useState(false);
  const started = useRef(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  const { data: lines = [], isError } = useQuery({ queryKey: ["live-replay-chat", replay.stream_id], queryFn: () => loadReplayChat(replay.stream_id) });
  const before = replay.parts.slice(0, part).reduce((sum, p) => sum + p.seconds, 0);
  const shown = chatSoFar(lines, replay.started_at, before + at);
  useEffect(() => { const box = chatEnd.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [shown.length]);
  const mine = replay.host_id === userId;

  const remove = async () => {
    try {
      await deleteMyContent("live_replay", replay.id);
      toast.success(tr("Replay deleted"));
      onDeleted();
    } catch (error) {
      console.error("[live-replay] Could not delete", error);
      toast.error(trText((error as { message?: string })?.message) || tr("Could not delete. Try again."));
    }
  };

  return (
    <section aria-label={replay.title} className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
      <Card className="self-start overflow-hidden">
        <RecordedVideo key={part} src={replay.parts[part].url} autoPlay={started.current} preload={IS_LITE ? "none" : "metadata"}
          className="aspect-video w-full bg-black object-contain"
          onPlay={() => { started.current = true; }}
          onTimeUpdate={(event) => { const time = event.currentTarget.currentTime; if (time < 1e6) setAt(Math.floor(Math.min(time, replay.parts[part].seconds))); }}
          onEnded={() => { if (started.current && part + 1 < replay.parts.length) { setAt(0); setPart(part + 1); } }} />
        {replay.parts.length > 1 && (
          <div role="group" aria-label={tr("Parts")} className="flex flex-wrap gap-2 px-4 pt-3">
            {replay.parts.map((p, i) => (
              <Button key={p.url} size="sm" variant={i === part ? "default" : "outline"} aria-pressed={i === part} onClick={() => { started.current = true; setAt(0); setPart(i); }}>
                {tr("Part {number} · {length}", { number: i + 1, length: clock(p.seconds) })}
              </Button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 p-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words font-semibold">{replay.title}</h2>
            <p className="truncate text-sm text-muted-foreground">
              {mine ? tr("Your replay") : tr("Replay from {name}", { name: replay.host?.username ?? tr("PIXEL creator") })} · {clock(replay.seconds)}
            </p>
          </div>
          {mine
            ? <Button variant="ghost" size="icon" aria-label={tr("Delete replay")} onClick={() => setAsking(true)}><Trash2 className="h-5 w-5" /></Button>
            : <ReportButton type="live_replay" id={replay.id} ownerId={replay.host_id} className="shrink-0 p-2 text-muted-foreground hover:text-foreground"><Flag className="h-5 w-5" /></ReportButton>}
          <Button variant="ghost" size="icon" aria-label={tr("Close")} onClick={onClose}><X className="h-5 w-5" /></Button>
        </div>
      </Card>
      <Card className="flex h-64 flex-col overflow-hidden lg:h-auto lg:max-h-[520px]">
        <h2 className="border-b p-4 font-semibold">{tr("Chat replay")}</h2>
        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          {shown.map((line) => (
            <div key={line.id} className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words"><span className="me-2 font-semibold">{line.user_id === userId ? tr("You") : line.name ?? tr("Viewer")}</span>{line.content}</p>
              <ReportButton type="live_message" id={line.id} ownerId={line.user_id} className="p-1 text-muted-foreground hover:text-foreground"><Flag className="h-3.5 w-3.5" /></ReportButton>
            </div>
          ))}
          {!shown.length && <p className="text-muted-foreground">{isError ? tr("Could not load live chat.") : lines.length ? tr("The chat appears as the replay plays.") : tr("Nobody wrote anything in this Live.")}</p>}
          <div ref={chatEnd} />
        </div>
      </Card>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Delete this replay?")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Nobody will be able to watch it any more. This can't be undone.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>{tr("Delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export function ReplayList({ openId, onOpen }: { openId: string | null; onOpen: (id: string) => void }) {
  const { data: replays, isError, refetch } = useQuery({ queryKey: ["live-replays"], queryFn: () => loadReplays() });
  if (isError) return <Card className="mt-8 flex flex-col items-center gap-3 p-6 text-center text-sm"><p>{tr("Couldn't load replays")}</p><Button variant="outline" size="sm" onClick={() => void refetch()}>{tr("Try again")}</Button></Card>;
  if (!replays?.length) return null;
  return (
    <section className="mt-10">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><History className="h-5 w-5" /> {tr("Replays")}</h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {replays.map((replay) => (
          <li key={replay.id}>
            <button type="button" onClick={() => onOpen(replay.id)} aria-current={openId === replay.id || undefined}
              className="flex w-full items-center gap-3 rounded-lg border bg-card p-4 text-start hover:border-primary/60 aria-[current]:border-primary">
              <Avatar><AvatarImage src={replay.host?.avatar_url ?? undefined} /><AvatarFallback>{replay.host?.username?.[0]?.toUpperCase() ?? "P"}</AvatarFallback></Avatar>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{replay.title}</span>
                <span className="block truncate text-sm text-muted-foreground">{replay.host?.username ?? tr("PIXEL creator")} · {formatDistanceToNow(new Date(replay.created_at), { addSuffix: true })}</span>
              </span>
              <span className="flex items-center gap-1 text-sm text-muted-foreground"><Play className="h-4 w-4" />{clock(replay.seconds)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
