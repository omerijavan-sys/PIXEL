import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { db, errMessage } from "@/lib/db";
import { tr } from "@/lib/i18n";

interface Person { id: string; username: string; full_name: string | null; avatar_url: string | null }
interface Props { eventId: string; title: string; hostId: string; already: Set<string>; onClose: () => void; onInvited: () => void }

/** Lets an event's host pick friends to invite. Each one is notified by the database. */
export function InviteFriends({ eventId, title, hostId, already, onClose, onInvited }: Props) {
  const [friends, setFriends] = useState<Person[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: rows, error } = await db.from("friendships").select("user_low_id, user_high_id")
        .or(`user_low_id.eq.${hostId},user_high_id.eq.${hostId}`);
      const ids = ((rows ?? []) as { user_low_id: string; user_high_id: string }[]).map((f) => (f.user_low_id === hostId ? f.user_high_id : f.user_low_id));
      const people = ids.length ? await db.from("profiles").select("id, username, full_name, avatar_url").in("id", ids).order("username") : { data: [], error: null };
      if (!active) return;
      if (error || people.error) toast.error(tr("Could not load your friends."));
      setFriends((people.data ?? []) as Person[]);
    })();
    return () => { active = false; };
  }, [hostId]);

  const toggle = (id: string) => setPicked((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const send = async () => {
    setSending(true);
    const { error } = await db.from("event_rsvps").insert([...picked].map((user_id) => ({ event_id: eventId, user_id, status: "invited" })));
    setSending(false);
    if (error) return toast.error(errMessage(error, tr("Could not send the invites")));
    toast.success(picked.size === 1 ? tr("Invite sent") : tr("{count} invites sent", { count: picked.size }));
    onInvited();
    onClose();
  };

  const needle = query.trim().toLowerCase();
  const shown = (friends ?? []).filter((p) => `${p.username} ${p.full_name ?? ""}`.toLowerCase().includes(needle));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("Invite friends")}</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("Search friends")} aria-label={tr("Search friends")} />
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {friends === null && <p className="py-6 text-center text-sm text-muted-foreground">{tr("Loading…")}</p>}
          {friends?.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{tr("Add friends on PIXEL to invite them.")}</p>}
          {Boolean(friends?.length) && shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{tr("No friends match “{query}”.", { query })}</p>}
          {shown.map((p) => {
            const done = already.has(p.id);
            return (
              <label key={p.id} className={`flex items-center gap-3 rounded-lg p-2 ${done ? "opacity-60" : "cursor-pointer hover:bg-accent/30"}`}>
                <Avatar className="h-9 w-9"><AvatarImage src={p.avatar_url ?? undefined} alt="" /><AvatarFallback>{p.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.full_name || p.username}</span>
                {done ? <span className="text-xs text-muted-foreground">{tr("Already invited")}</span>
                  : <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4" />}
              </label>
            );
          })}
        </div>
        <Button disabled={!picked.size || sending} onClick={() => void send()}>{sending ? tr("Sending…") : picked.size ? tr("Invite {count}", { count: picked.size }) : tr("Invite")}</Button>
      </DialogContent>
    </Dialog>
  );
}
