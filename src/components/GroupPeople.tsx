import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Crown, Loader2, Pencil, Search } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { GroupEdit } from "@/components/GroupEdit";
import { GroupFace } from "@/components/ChatExtras";
import type { ChatGroup } from "@/lib/chat-groups";
import { db, errMessage } from "@/lib/db";
import type { GroupPerson } from "@/lib/group-invites";
import { tr } from "@/lib/i18n";

type Person = { id: string; username: string; avatar_url: string | null };

const Face = ({ person }: { person: Person }) => (
  <Avatar className="h-9 w-9"><AvatarImage src={person.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback className="text-xs">{person.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
);

/** A searchable list to tick people in. */
export function PeoplePicker({ people, picked, onChange }: { people: Person[]; picked: string[]; onChange: (picked: string[]) => void }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const shown = people.filter((person) => !query || person.username.toLowerCase().includes(query));
  return (
    <div className="space-y-2">
      <label className="relative block">
        <Search className="pointer-events-none absolute start-3 z-10 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr("Search people")} aria-label={tr("Search people")} className="ps-9" />
      </label>
      <ul className="max-h-52 space-y-1 overflow-y-auto">
        {shown.map((person) => {
          const on = picked.includes(person.id);
          return (
            <li key={person.id}>
              <button type="button" role="checkbox" aria-checked={on} onClick={() => onChange(on ? picked.filter((id) => id !== person.id) : [...picked, person.id])}
                className="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-accent/10">
                <Face person={person} />
                <span className="min-w-0 flex-1 truncate text-sm">{person.username}</span>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-primary bg-primary text-primary-foreground" : "border-white/30"}`}>{on && <Check className="h-3.5 w-3.5" />}</span>
              </button>
            </li>
          );
        })}
        {!shown.length && <li className="py-4 text-center text-sm text-muted-foreground">{tr("Nobody found.")}</li>}
      </ul>
    </div>
  );
}

/** What a group is and who is in it. Its owner can change it, and invite and remove people here; anyone can leave. */
export function GroupPeople({ group, everyone, open, onOpenChange, onLeft, onChanged }: {
  group: ChatGroup; onChanged: () => void; everyone: Person[]; open: boolean; onOpenChange: (open: boolean) => void; onLeft: () => void;
}) {
  const { user } = useAuth();
  const { id: groupId, name } = group;
  const [editing, setEditing] = useState(false);
  const [people, setPeople] = useState<GroupPerson[] | "failed" | null>(null);
  const [inviting, setInviting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc("chat_group_people", { _group: groupId });
    if (error) console.error("[groups] Could not load the people", error);
    setPeople(error ? "failed" : ((data ?? []) as GroupPerson[]));
  }, [groupId]);
  useEffect(() => { if (open) { setInviting(false); setEditing(false); setPicked([]); void load(); } }, [open, load]);

  const run = async (fn: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const { error } = await db.rpc(fn, { _group: groupId, ...args });
    setBusy(false);
    if (error) { toast.error(errMessage(error, tr("That didn't work. Try again."))); return false; }
    toast.success(done);
    return true;
  };
  const leave = async () => {
    if (window.confirm(tr("Leave {name}? You won't see its messages any more.", { name })) && await run("leave_chat_group", {}, tr("You left the group"))) onLeft();
  };
  const remove = async (person: GroupPerson) => {
    if (!person.invited && !window.confirm(tr("Remove {username} from {name}?", { username: person.username, name }))) return;
    if (await run("leave_chat_group", { _person: person.id }, person.invited ? tr("Invite taken back") : tr("Removed"))) void load();
  };
  const invite = async () => {
    if (!await run("invite_to_chat_group", { _people: picked }, picked.length === 1 ? tr("Invite sent") : tr("Invites sent"))) return;
    setPicked([]);
    setInviting(false);
    void load();
  };

  const list = Array.isArray(people) ? people : [];
  const owner = list.some((person) => person.owner && person.id === user?.id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          {!inviting && !editing && <GroupFace url={group.avatar_url} className="mx-auto mb-2 h-20 w-20" />}
          <DialogTitle className={`break-words ${inviting || editing ? "pe-6" : "text-center"}`}>{editing ? tr("Edit group") : inviting ? tr("Invite people") : name}</DialogTitle>
          {!inviting && !editing && group.description && <p className="whitespace-pre-wrap break-words text-center text-sm">{group.description}</p>}
          <DialogDescription className={inviting || editing ? "" : "text-center"}>{editing ? tr("Everyone in the group sees what you change.") : inviting ? tr("They choose whether to join.") : tr("People who join can read everything sent in this group.")}</DialogDescription>
          {!inviting && !editing && group.owner && <Button type="button" size="sm" variant="outline" className="mx-auto" onClick={() => setEditing(true)}><Pencil className="me-1.5 h-4 w-4" />{tr("Edit group")}</Button>}
        </DialogHeader>
        {editing && user ? <GroupEdit group={group} userId={user.id} onCancel={() => setEditing(false)} onDone={() => { setEditing(false); onChanged(); }} /> : inviting ? (
          <>
            <PeoplePicker people={everyone.filter((person) => !list.some((other) => other.id === person.id))} picked={picked} onChange={setPicked} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setInviting(false)}>{tr("Back")}</Button>
              <Button disabled={busy || !picked.length} onClick={() => void invite()}>{picked.length > 1 ? tr("Send {count} invites", { count: picked.length }) : tr("Send invite")}</Button>
            </div>
          </>
        ) : people === null ? <Loader2 className="mx-auto my-6 h-6 w-6 animate-spin" aria-label={tr("Loading")} />
          : people === "failed" ? <Button variant="outline" onClick={() => { setPeople(null); void load(); }}>{tr("Couldn't load the people. Try again")}</Button> : (
          <>
            <ul className="space-y-1">
              {list.map((person) => (
                <li key={person.id} className="flex items-center gap-3 py-1.5">
                  <Link to={`/profile/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Face person={person} />
                    <span className="min-w-0"><span className="block truncate text-sm font-medium">{person.id === user?.id ? tr("You") : person.username}</span>
                      {(person.owner || person.invited) && <span className="flex items-center gap-1 text-xs text-muted-foreground">{person.owner ? <><Crown className="h-3 w-3" />{tr("Owner")}</> : tr("Invited")}</span>}</span>
                  </Link>
                  {owner && person.id !== user?.id && <Button size="sm" variant="ghost" disabled={busy} aria-label={person.invited ? tr("Take back invite for {username}", { username: person.username }) : tr("Remove {username}", { username: person.username })} onClick={() => void remove(person)}>{person.invited ? tr("Undo") : tr("Remove")}</Button>}
                </li>
              ))}
            </ul>
            <div className={`grid gap-2 ${owner ? "grid-cols-2" : ""}`}>
              <Button variant="outline" disabled={busy} onClick={() => void leave()}>{tr("Leave group")}</Button>
              {owner && <Button disabled={busy} onClick={() => setInviting(true)}>{tr("Invite people")}</Button>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
