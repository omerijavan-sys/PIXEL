import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useChatGroups } from "@/lib/chat-groups";
import { getChatState } from "@/lib/chat-state";
import { db } from "@/lib/db";
import { messagePreview } from "@/lib/messages";
import { tr } from "@/lib/i18n";

/** Few at a time, so one message can't be sprayed at everyone. */
const MAX_FORWARDS = 5;
type Person = { id: string; username: string; full_name: string | null; avatar_url: string | null };

async function sendTo(kind: "person" | "group", id: string, userId: string, content: string) {
  if (kind === "group") {
    const { error } = await db.from("group_messages").insert({ group_id: id, sender_id: userId, content, forwarded: true });
    if (error) throw error;
    return;
  }
  const { error } = await db.from("messages").insert({ sender_id: userId, receiver_id: id, content, forwarded: true });
  if (error) throw error;
  // Someone who hasn't accepted you yet hears about it once, from the database.
  if ((await getChatState(id))?.waiting) return;
  await db.from("notifications").insert({ user_id: id, from_user_id: userId, type: "message", title: "New message", body: messagePreview(content, false).substring(0, 100) });
}

/** Sends a copy of a message to other people and groups. It says "Forwarded" there. */
export function ForwardDialog({ content, userId, onClose }: { content: string | null; userId?: string; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const { data: groups = [] } = useChatGroups(content ? userId : undefined);
  // The people you wrote with last, then everyone the search finds.
  const { data: people = [], isPending } = useQuery({
    queryKey: ["forward-people", userId, text.trim()],
    enabled: !!content && !!userId,
    queryFn: async () => {
      const query = db.from("profiles").select("id, username, full_name, avatar_url").eq("is_deactivated", false).neq("id", userId);
      const words = text.trim().replace(/[\\%_,()."]/g, "");
      if (words) {
        const { data, error } = await query.or(`username.ilike.%${words}%,full_name.ilike.%${words}%`).limit(20);
        if (error) throw error;
        return (data ?? []) as Person[];
      }
      const { data: recent, error: recentError } = await db.from("messages").select("sender_id, receiver_id").eq("sender_id", userId).order("created_at", { ascending: false }).limit(200);
      if (recentError) throw recentError;
      const ids = [...new Set(((recent ?? []) as { receiver_id: string }[]).map((message) => message.receiver_id))].slice(0, 30);
      if (!ids.length) return [];
      const { data, error } = await query.in("id", ids);
      if (error) throw error;
      return ((data ?? []) as Person[]).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    },
  });
  const [names, setNames] = useState<Record<string, string>>({});
  const rows = useMemo(() => [
    ...groups.filter((group) => group.name.toLowerCase().includes(text.trim().toLowerCase())).map((group) => ({ key: `group:${group.id}`, name: group.name, note: tr("Group chat"), avatar: group.avatar_url ?? null, group: true })),
    ...people.map((person) => ({ key: `person:${person.id}`, name: person.full_name || person.username, note: `\u200e@${person.username}`, avatar: person.avatar_url, group: false })),
  ], [groups, people, text]);

  const close = () => { if (sending.current) return; setPicked([]); setText(""); onClose(); };
  const toggle = (key: string, name: string) => {
    if (!picked.includes(key) && picked.length >= MAX_FORWARDS) return void toast.info(tr("You can forward to {max} chats at a time.", { max: MAX_FORWARDS }));
    setNames((all) => ({ ...all, [key]: name }));
    setPicked((all) => all.includes(key) ? all.filter((other) => other !== key) : [...all, key]);
  };
  const send = async () => {
    if (!content || !userId || sending.current) return;
    sending.current = true;
    setBusy(true);
    const failed: string[] = [];
    for (const key of picked) {
      const [kind, id] = key.split(":") as ["person" | "group", string];
      try { await sendTo(kind, id, userId, content); } catch (error) { console.error("[messages] Could not forward", error); failed.push(key); }
    }
    sending.current = false;
    setBusy(false);
    if (failed.length) {
      setPicked(failed); // those that worked aren't sent twice
      return void toast.error(tr("Couldn't forward to {names}.", { names: failed.map((key) => names[key]).join(", ") }));
    }
    toast.success(tr("Forwarded##done"));
    close();
  };

  return (
    <Dialog open={!!content} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="glass flex max-h-[80vh] flex-col">
        <DialogHeader><DialogTitle>{tr("Forward message")}</DialogTitle><DialogDescription className="line-clamp-2 break-words">{content && messagePreview(content)}</DialogDescription></DialogHeader>
        <label className="relative block">
          <Search className="pointer-events-none absolute start-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input value={text} onChange={(event) => setText(event.target.value)} placeholder={tr("Search people and groups")} aria-label={tr("Search people and groups")} className="ps-9" />
        </label>
        <ul className="min-h-[120px] flex-1 space-y-1 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.key}>
              <button type="button" role="checkbox" aria-checked={picked.includes(row.key)} disabled={busy} onClick={() => toggle(row.key, row.name)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-white/[0.06]">
                <Avatar className="h-10 w-10"><AvatarImage src={row.avatar ?? undefined} alt="" className="object-cover" /><AvatarFallback>{row.group ? <Users className="h-5 w-5" /> : row.name[0]?.toUpperCase()}</AvatarFallback></Avatar>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{row.name}</span><span className="block truncate text-xs text-muted-foreground">{row.note}</span></span>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${picked.includes(row.key) ? "border-primary bg-primary text-white" : "border-white/30"}`}>{picked.includes(row.key) && <Check className="h-3.5 w-3.5" />}</span>
              </button>
            </li>
          ))}
          {rows.length === 0 && !isPending && <p className="py-8 text-center text-sm text-muted-foreground">{text.trim() ? tr("Nobody found.") : tr("Search for someone to send this to.")}</p>}
        </ul>
        <Button disabled={!picked.length || busy} onClick={() => void send()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : picked.length ? tr("Forward to {count}", { count: picked.length }) : tr("Forward##button")}</Button>
      </DialogContent>
    </Dialog>
  );
}
