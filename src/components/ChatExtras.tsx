import { useState } from "react";
import { BarChart3, FileText, Image as ImageIcon, Loader2, Pin, Plus, Timer, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { db, errMessage } from "@/lib/db";
import { CHAT_TIMERS, messagePreview, noticeText, timerName } from "@/lib/messages";
import type { ThreadMessage } from "@/lib/thread";
import { tr } from "@/lib/i18n";

/** A group's photo, or a sign for a group without one. */
export const GroupFace = ({ url, className = "h-10 w-10" }: { url?: string | null; className?: string }) => (
  <Avatar className={`shrink-0 ${className}`}><AvatarImage src={url ?? undefined} alt="" className="object-cover" /><AvatarFallback className="bg-primary/20"><Users className="h-1/2 w-1/2 text-primary" /></AvatarFallback></Avatar>
);

/** A line such as "Group photo changed by ben" between the messages. */
export const NoticeLine = ({ id, content, name }: { id: string; content: string; name: string }) => (
  <p data-message={id} className="mx-auto w-fit max-w-[85%] break-words rounded-full bg-white/[0.06] px-3 py-1 text-center text-[11px] text-zinc-400">{noticeText(content, name)}</p>
);

/** What is pinned, above the messages. Tapping it goes there; with several, the next one shows after. */
export function PinnedBar({ pinned, onGo, onUnpin }: { pinned: ThreadMessage[]; onGo: (id: string) => void; onUnpin?: (id: string) => void }) {
  const [at, setAt] = useState(0);
  if (!pinned.length) return null;
  const index = at % pinned.length;
  const message = pinned[index];
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-white/[0.04] ps-4 pe-2">
      <Pin className="h-4 w-4 shrink-0 text-primary" />
      <button type="button" className="min-w-0 flex-1 py-2 text-start" onClick={() => { onGo(message.id); setAt(index + 1); }}>
        <span className="block text-[11px] font-semibold text-primary">{pinned.length > 1 ? tr("Pinned message {number} of {count}", { number: index + 1, count: pinned.length }) : tr("Pinned message")}</span>
        <span className="block truncate text-xs text-zinc-300">{messagePreview(message.content)}</span>
      </button>
      {onUnpin && <button type="button" aria-label={tr("Unpin message")} className="rounded-full p-2 text-zinc-400 hover:bg-white/10" onClick={() => onUnpin(message.id)}><X className="h-4 w-4" /></button>}
    </div>
  );
}

/** What can go with a message besides words. */
export function AttachMenu({ busy, className, onMedia, onDocument, onPoll }: { busy: boolean; className?: string; onMedia: () => void; onDocument: () => void; onPoll: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" disabled={busy} aria-label={tr("Attach")} className={`h-9 w-9 shrink-0 ${className ?? ""}`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-5 w-5" />}</Button></DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="min-w-[190px] border-white/10 bg-[#15131a] text-zinc-100">
        <DropdownMenuItem onSelect={onMedia}><ImageIcon className="me-2 h-4 w-4" />{tr("Photo or video")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={onDocument}><FileText className="me-2 h-4 w-4" />{tr("Document")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={onPoll}><BarChart3 className="me-2 h-4 w-4" />{tr("Poll")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Chooses how long new messages stay. Everyone in the chat is told. */
export function TimerDialog({ open, onOpenChange, other, group, current, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; other?: string; group?: string; current: number; onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const choose = async (seconds: number) => {
    if (seconds === current) return onOpenChange(false);
    setBusy(true);
    const { error } = await db.rpc("set_chat_timer", { _other: other ?? null, _group: group ?? null, _seconds: seconds });
    setBusy(false);
    if (error) {
      console.error("[chat] Could not change disappearing messages", error);
      return void toast.error(errMessage(error, tr("That didn't work. Try again.")));
    }
    onOpenChange(false);
    onSaved();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Timer className="h-5 w-5" />{tr("Disappearing messages")}</DialogTitle>
          <DialogDescription>{tr("New messages are deleted for everyone after the time you choose. Earlier ones stay. People can still save or photograph what they see, and reported messages are kept until our team has looked.")}</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label={tr("Disappearing messages")} className="space-y-1">
          {CHAT_TIMERS.map((seconds) => (
            <button key={seconds} type="button" role="radio" aria-checked={seconds === current} disabled={busy} onClick={() => void choose(seconds)} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-start text-sm hover:bg-white/[0.06]">
              {timerName(seconds)}<span className={`h-5 w-5 rounded-full border ${seconds === current ? "border-[6px] border-primary" : "border-white/30"}`} />
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
