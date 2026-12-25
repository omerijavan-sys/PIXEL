import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Check, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { db, errMessage } from "@/lib/db";
import { readPoll, writePoll } from "@/lib/messages";
import { tr } from "@/lib/i18n";

type Vote = { user_id: string; choice: number };

/** A poll in a chat. Everyone in the chat can see who voted for what. */
export function ChatPoll({ type, message, userId, nameOf }: {
  type: "message" | "group_message";
  /** `voted_at` changes with every vote, which is how other phones hear about it. */
  message: { id: string; content: string; voted_at?: string | null };
  userId?: string;
  nameOf: (id: string) => string;
}) {
  const poll = readPoll(message.content);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = ["chat-poll", message.id, message.voted_at ?? null];
  const { data: votes = [], isError, refetch } = useQuery({
    queryKey: key,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await db.from("chat_poll_votes").select("user_id, choice").eq(type === "message" ? "message_id" : "group_message_id", message.id);
      if (error) { console.error("[chat] Could not load the votes", error); throw error; }
      return (data ?? []) as Vote[];
    },
  });
  if (!poll) return null;
  const mine = votes.filter((vote) => vote.user_id === userId).map((vote) => vote.choice);
  const people = new Set(votes.map((vote) => vote.user_id)).size;

  const vote = async (choice: number) => {
    if (busy || !userId) return;
    const next = mine.includes(choice) ? mine.filter((other) => other !== choice) : poll.many ? [...mine, choice] : [choice];
    const before = votes;
    setBusy(true);
    queryClient.setQueryData<Vote[]>(key, [...votes.filter((other) => other.user_id !== userId), ...next.map((one) => ({ user_id: userId, choice: one }))]);
    const { error } = await db.rpc("vote_in_chat_poll", { _type: type, _id: message.id, _choices: next });
    setBusy(false);
    if (!error) return;
    console.error("[chat] Could not vote", error);
    queryClient.setQueryData(key, before);
    toast.error(errMessage(error, tr("Couldn't count your vote. Try again.")));
  };

  return (
    <div className="w-60 max-w-full">
      <p className="flex items-start gap-2 text-sm font-semibold"><BarChart3 className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{poll.q}</span></p>
      <p className="mt-0.5 text-[11px] opacity-70">{poll.many ? tr("Pick one or more") : tr("Pick one")}</p>
      {isError ? <button type="button" className="mt-2 text-xs underline" onClick={() => void refetch()}>{tr("Couldn't load the votes. Try again")}</button> : (
        <div role="group" aria-label={poll.q} className="mt-2 space-y-1.5">
          {poll.options.map((option, choice) => {
            const chosen = votes.filter((one) => one.choice === choice);
            const on = mine.includes(choice);
            return (
              <div key={choice}>
                <button type="button" role={poll.many ? "checkbox" : "radio"} aria-checked={on} onClick={() => void vote(choice)} className="relative flex w-full items-center gap-2 overflow-hidden rounded-lg border border-current/20 bg-black/20 px-2.5 py-2 text-start text-sm">
                  <span aria-hidden="true" className="absolute inset-y-0 start-0 bg-current opacity-15 transition-[width]" style={{ width: `${people ? (chosen.length / people) * 100 : 0}%` }} />
                  <span className={`relative flex h-4 w-4 shrink-0 items-center justify-center border border-current ${poll.many ? "rounded" : "rounded-full"}`}>{on && <Check className="h-3 w-3" />}</span>
                  <span className="relative min-w-0 flex-1 break-words">{option}</span>
                  <span className="relative text-xs tabular-nums">{chosen.length}</span>
                </button>
                {open && chosen.length > 0 && <p className="mt-0.5 break-words px-1 text-[11px] opacity-75">{chosen.map((one) => (one.user_id === userId ? tr("You") : nameOf(one.user_id))).join(", ")}</p>}
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-1.5 flex items-center justify-between gap-2 text-[11px] opacity-80">
        <span>{people === 1 ? tr("{count} person voted", { count: people }) : tr("{count} people voted", { count: people })}</span>
        {people > 0 && <button type="button" aria-expanded={open} className="py-1 underline" onClick={() => setOpen(!open)}>{open ? tr("Hide names") : tr("See who voted")}</button>}
      </p>
    </div>
  );
}

/** Makes a poll. `onSend` returns false when it couldn't be sent, so nothing typed is lost. */
export function PollDialog({ open, onOpenChange, onSend }: { open: boolean; onOpenChange: (open: boolean) => void; onSend: (content: string) => Promise<boolean> }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [many, setMany] = useState(false);
  const [busy, setBusy] = useState(false);
  const content = writePoll(question, options, many);
  const send = async () => {
    if (!content || busy) return;
    setBusy(true);
    const sent = await onSend(content);
    setBusy(false);
    if (!sent) return;
    setQuestion("");
    setOptions(["", ""]);
    setMany(false);
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{tr("New poll")}</DialogTitle><DialogDescription>{tr("Everyone in the chat can see who voted.")}</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <Input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={200} placeholder={tr("Ask a question")} aria-label={tr("Ask a question")} />
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-1">
              <Input value={option} onChange={(event) => setOptions(options.map((other, at) => (at === index ? event.target.value : other)))} maxLength={100} placeholder={tr("Option {number}", { number: index + 1 })} aria-label={tr("Option {number}", { number: index + 1 })} />
              {options.length > 2 && <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={tr("Remove option {number}", { number: index + 1 })} onClick={() => setOptions(options.filter((_, at) => at !== index))}><X className="h-4 w-4" /></Button>}
            </div>
          ))}
          {options.length < 10 && <Button type="button" variant="ghost" size="sm" onClick={() => setOptions([...options, ""])}><Plus className="me-1 h-4 w-4" />{tr("Add option")}</Button>}
          <label className="flex items-center justify-between gap-3 text-sm">{tr("Let people pick more than one")}<Switch checked={many} onCheckedChange={setMany} /></label>
          <Button type="submit" className="w-full" disabled={!content || busy}>{tr("Send poll")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
