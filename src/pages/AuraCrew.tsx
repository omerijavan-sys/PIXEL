import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Crown, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { PageLayout } from "@/components/PageLayout";
import { ReportButton } from "@/components/ReportDialog";
import { StyledName } from "@/components/StyledName";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { CREW_BONUSES, nextCrewBonus } from "@/lib/shop";
import { tr } from "@/lib/i18n";

interface Person { id: string; username: string; avatar_url: string | null }
interface CrewPage {
  joined: boolean; leader: boolean; invites: { id: string; name: string; from: string }[]; friends: Person[];
  crew: { id: string; name: string; total: number; bonus: number; members: (Person & { leader: boolean; aura: number | null })[]; invited: Person[] } | null;
}

const Row = ({ person, note, children }: { person: Person; note?: ReactNode; children?: ReactNode }) => (
  <li className="flex items-center gap-3 py-2">
    <Link to={`/profile/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar className="h-10 w-10"><AvatarImage src={person.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{person.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
      <span className="min-w-0 text-sm"><StyledName userId={person.id} name={person.username} className="block truncate font-medium" />{note && <span className="block text-xs text-muted-foreground">{note}</span>}</span>
    </Link>
    {children}
  </li>
);

const AuraCrew = () => {
  const { user } = useAuth();
  const [page, setPage] = useState<CrewPage | null>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc("my_crew");
    if (error) console.error("[crew] Could not load the crew", error);
    setPage(data ?? null);
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const run = async (fn: string, args: Record<string, unknown>, done: string, question?: string) => {
    if (question && !window.confirm(question)) return;
    setBusy(true);
    const { error } = await db.rpc(fn, args);
    if (error) toast.error(errMessage(error, tr("That didn't work. Try again.")));
    else toast.success(done);
    await load();
    setBusy(false);
  };

  const crew = page?.crew;
  const next = crew && nextCrewBonus(crew.total);
  const playing = crew?.members.filter((member) => member.aura !== null).length ?? 0;
  const full = !!crew && crew.members.length + crew.invited.length >= 8;

  return (
    <PageLayout title={tr("Crew")} subtitle={tr("Up to 8 friends who glow together.")}>
      {page === undefined && <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label={tr("Loading")} /></div>}
      {page === null && <Card className="space-y-3 p-8 text-center"><p>{tr("Couldn't load your crew.")}</p><Button variant="secondary" onClick={() => { setPage(undefined); void load(); }}>{tr("Try again")}</Button></Card>}

      {page && !page.joined && (
        <Card className="space-y-3 border-primary p-4 text-center">
          <p className="text-sm">{crew ? tr("You left the Aura Season, so you don't count for your crew right now.") : tr("Join the Aura Season first. Crew members see each other's Aura.")}</p>
          <Button asChild><Link to="/aura">{tr("Go to Aura Season")}</Link></Button>
        </Card>
      )}

      {page && page.invites.length > 0 && (
        <Card className="p-4">
          <h2 className="font-semibold">{tr("Invites")}</h2>
          <ul className="divide-y divide-white/10">{page.invites.map((invite) => (
            <li key={invite.id} className="flex flex-wrap items-center gap-2 py-3">
              <span className="min-w-[8rem] flex-1 text-sm"><b className="block">{invite.name}</b><span className="text-muted-foreground">{tr("from @{from}", { from: invite.from })}</span></span>
              <Button size="sm" disabled={busy || !page.joined || !!crew} aria-label={tr("Join {name}", { name: invite.name })} onClick={() => void run("answer_crew_invite", { _crew: invite.id, _accept: true }, tr("You're in {name}", { name: invite.name }))}>{tr("Join")}</Button>
              <Button size="sm" variant="secondary" disabled={busy} aria-label={tr("Decline {name}", { name: invite.name })} onClick={() => void run("answer_crew_invite", { _crew: invite.id, _accept: false }, tr("Invite declined"))}>{tr("Decline")}</Button>
              <ReportButton type="crew" id={invite.id} ownerId={null} />
            </li>
          ))}</ul>
          {crew && <p className="text-xs text-muted-foreground">{tr("Leave your crew to join another.")}</p>}
        </Card>
      )}

      {page && page.joined && !crew && (
        <Card className="p-4">
          <h2 className="font-semibold">{tr("Start a crew")}</h2>
          <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); void run("create_crew", { _name: name }, tr("Your crew is ready. Invite your friends.")); }}>
            <Input aria-label={tr("Crew name")} placeholder={tr("Crew name")} value={name} maxLength={24} onChange={(event) => setName(event.target.value)} />
            <Button type="submit" disabled={busy || name.trim().length < 3}>{tr("Start##button")}</Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">{tr("3 to 24 characters. The name can't be changed later.")}</p>
        </Card>
      )}

      {crew && (
        <>
          <Card className="space-y-3 p-4 text-center">
            <h2 className="break-words text-2xl font-bold">{crew.name}</h2>
            <p><span className="text-4xl font-black">{crew.total}</span> <span className="text-sm text-muted-foreground">{tr("Aura together this month")}</span></p>
            {next && (
              <div>
                <div role="progressbar" aria-label={tr("Progress to the next crew bonus")} aria-valuemin={0} aria-valuemax={next.from} aria-valuenow={crew.total} className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(crew.total / next.from) * 100}%` }} />
                </div>
                <p className="mt-1 text-sm">{tr("{from} more for {tokens} bonus tokens each", { from: next.from - crew.total, tokens: next.tokens })}</p>
              </div>
            )}
            <p className="text-sm text-muted-foreground">{playing < 3 ? tr("A crew needs 3 people in the Aura Season to earn a bonus.") : crew.bonus > 0 ? tr("Your bonus so far: {bonus} tokens each.", { bonus: crew.bonus }) : ""}</p>
          </Card>

          <Card className="p-4">
            <h2 className="font-semibold">{tr("Members ({count} of 8)", { count: crew.members.length })}</h2>
            <ul className="divide-y divide-white/10">
              {crew.members.map((member) => (
                <Row key={member.id} person={member} note={member.leader ? <span className="inline-flex items-center gap-1"><Crown className="h-3 w-3 text-amber-300" />{tr("Leader")}</span> : member.aura === null ? tr("Not counting this month") : undefined}>
                  {member.aura !== null && <b className="tabular-nums">{member.aura}</b>}
                  {page.leader && member.id !== user?.id && <Button size="icon" variant="ghost" disabled={busy} aria-label={tr("Remove {username}", { username: member.username })} onClick={() => void run("leave_crew", { _user_id: member.id }, tr("Removed"), tr("Remove @{username} from the crew?", { username: member.username }))}><X className="h-4 w-4" /></Button>}
                </Row>
              ))}
              {crew.invited.map((person) => (
                <Row key={person.id} person={person} note={tr("Invited")}>
                  {page.leader && <Button size="sm" variant="ghost" disabled={busy} aria-label={tr("Take back {username}'s invite", { username: person.username })} onClick={() => void run("leave_crew", { _user_id: person.id }, tr("Invite taken back"))}>{tr("Take back")}</Button>}
                </Row>
              ))}
            </ul>
          </Card>

          {page.leader && (
            <Card className="p-4">
              <h2 className="font-semibold">{tr("Invite people")}</h2>
              {full ? <p className="mt-1 text-sm text-muted-foreground">{tr("Your crew is full, counting invites.")}</p>
                : page.friends.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">{tr("Nobody to invite yet. You can invite friends, and people you follow who follow you back.")} <Link to="/friends" className="text-primary underline">{tr("Find people")}</Link></p>
                : <ul className="max-h-80 divide-y divide-white/10 overflow-y-auto">{page.friends.map((friend) => (
                  <Row key={friend.id} person={friend}><Button size="sm" variant="secondary" disabled={busy || !page.joined} aria-label={tr("Invite {username}", { username: friend.username })} onClick={() => void run("invite_to_crew", { _user_id: friend.id }, tr("Invited @{username}", { username: friend.username }))}>{tr("Invite")}</Button></Row>
                ))}</ul>}
            </Card>
          )}
        </>
      )}

      {page && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">{tr("Crew bonus")}</h2>
          <ul className="space-y-1 text-sm">{CREW_BONUSES.map(({ from, tokens }) => <li key={from} className="flex justify-between"><span>{tr("{from} Aura together", { from })}</span><b>{tr("{tokens} tokens each", { tokens })}</b></li>)}</ul>
          <p className="mt-3 text-xs text-muted-foreground">{tr("Paid when the month ends to everyone in the crew who reached Glow. Join at least 3 days before then to count.")}</p>
        </Card>
      )}

      {crew && page && (
        <div className="flex items-center justify-center gap-4">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run("leave_crew", {}, tr("You left the crew"), crew.members.length === 1 ? tr("Leave? Nobody else is here, so the crew will end.") : page.leader ? tr("Leave the crew? The person who has been here longest becomes leader.") : tr("Leave the crew?"))}>{tr("Leave crew")}</Button>
          {!page.leader && <ReportButton type="crew" id={crew.id} ownerId={null} />}
        </div>
      )}
    </PageLayout>
  );
};

export default AuraCrew;
