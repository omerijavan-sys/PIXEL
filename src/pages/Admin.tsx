import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { AdminLayout } from "@/components/AdminLayout";
import { Empty } from "@/components/PageLayout";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { compareWeeks, describeAction, describeNote, roleLabel, SUSPENSIONS, TEAM_ROLES, type TeamRole } from "@/lib/admin";
import { db, errMessage } from "@/lib/db";
import { REPORT_REASONS, reasonLabel } from "@/lib/reports";

const SELECT = "h-10 rounded-md border border-input bg-background px-2 text-sm";
const Loading = () => <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div>;
const Failed = ({ retry }: { retry: () => void }) => (
  <Empty><p className="mb-3">Couldn't load this.</p><Button size="sm" variant="secondary" onClick={retry}>Try again</Button></Empty>
);

/** Runs one change and says how it went. Resolves to whether it worked. */
async function change(name: string, args: Record<string, unknown>, done: string) {
  const { error } = await db.rpc(name, args);
  if (error) { console.error(`[admin] ${name} failed`, error); toast.error(errMessage(error, "That didn't work. Try again.")); return false; }
  toast.success(done);
  return true;
}

interface PersonRow { id: string; username: string | null; full_name: string | null; avatar_url: string | null }
const PersonLine = ({ person, detail, children }: { person: PersonRow; detail?: ReactNode; children?: ReactNode }) => (
  <Card className="flex flex-wrap items-center gap-3 p-3">
    <Link to={`/profile/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar className="h-12 w-12 shrink-0">
        <AvatarImage src={person.avatar_url ?? undefined} alt="" className="object-cover" />
        <AvatarFallback>{(person.full_name || person.username || "?")[0].toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{person.full_name || person.username || "Deleted account"}</span>
        {person.username && <span className="block truncate text-xs text-muted-foreground">@{person.username}</span>}
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </span>
    </Link>
    {children}
  </Card>
);

// ── Overview ───────────────────────────────────────────────────────────────
type Week = { new_members: number; active: number; posts: number; reels: number; messages: number };
type OverviewData = { members: number; open_reports: number; urgent_reports: number; open_appeals: number; suspended: number; week: Week; week_before: Week };

function Overview() {
  const { user } = useAuth();
  const [data, setData] = useState<OverviewData | null>();
  const load = useCallback(async () => {
    setData(undefined);
    const { data: result, error } = await db.rpc("team_overview");
    if (error) console.error("[admin] Could not load the overview", error);
    setData(error ? null : (result as OverviewData));
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (data === undefined) return <Loading />;
  if (!data) return <Failed retry={() => void load()} />;
  const waiting = data.open_reports + data.open_appeals;
  const protectedLogin = user?.factors?.some((factor) => factor.status === "verified");
  const weekly: [string, keyof Week][] = [["New members", "new_members"], ["Active members", "active"], ["Posts", "posts"], ["Reels", "reels"], ["Messages", "messages"]];
  return (
    <div className="space-y-4">
      {!protectedLogin && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-amber-400/40 p-4 text-sm">
          <p className="min-w-0 flex-1"><b>Protect your admin login.</b> Anyone with your password could suspend members. Two-factor authentication stops that.</p>
          <Button asChild size="sm"><Link to="/settings/privacy">Turn it on</Link></Button>
        </Card>
      )}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="font-semibold">{waiting ? `${waiting} waiting for review` : "Nothing waiting for review"}</p>
          <p className="text-sm text-muted-foreground">
            {data.open_reports} {data.open_reports === 1 ? "report" : "reports"}, {data.open_appeals} {data.open_appeals === 1 ? "appeal" : "appeals"}
            {data.urgent_reports > 0 && <b className="text-destructive"> · {data.urgent_reports} about a child or self-harm</b>}
          </p>
        </div>
        {waiting > 0 && <Button asChild size="sm"><Link to="/admin/reports">Review</Link></Button>}
      </Card>
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4"><p className="text-sm text-muted-foreground">Members</p><p className="text-3xl font-bold">{data.members.toLocaleString()}</p></Card>
        <Card className="p-4"><p className="text-sm text-muted-foreground">Suspended now</p><p className="text-3xl font-bold">{data.suspended.toLocaleString()}</p></Card>
      </div>
      <Card className="p-4">
        <h2 className="font-semibold">Last 7 days</h2>
        <dl className="mt-2 divide-y divide-border">
          {weekly.map(([label, key]) => (
            <div key={key} className="flex items-baseline justify-between gap-3 py-2">
              <dt className="text-sm">{label}<span className="block text-xs text-muted-foreground">{compareWeeks(data.week[key], data.week_before[key])}</span></dt>
              <dd className="text-xl font-bold tabular-nums">{data.week[key].toLocaleString()}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">Active means they posted, commented, reacted, followed or sent a message.</p>
      </Card>
    </div>
  );
}

// ── Members ────────────────────────────────────────────────────────────────
interface Member extends PersonRow {
  created_at: string; role: TeamRole | null; is_deactivated: boolean; is_suspended: boolean;
  suspended_until: string | null; suspension_reason: string | null; posts: number; reports: number;
}
const FILTERS = [{ id: "all", label: "Everyone" }, { id: "reported", label: "Reported" }, { id: "suspended", label: "Suspended" }];

function Members({ role }: { role: TeamRole }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [members, setMembers] = useState<Member[] | null>();
  const [more, setMore] = useState(false);
  const [chosen, setChosen] = useState<Member | null>(null);
  const [reason, setReason] = useState("");
  const [length, setLength] = useState("1");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const { data, error } = await db.rpc("team_find_members", { _query: query, _filter: filter, _offset: 0 });
      if (!active) return;
      if (error) console.error("[admin] Could not load members", error);
      setMembers(error ? null : (data as Member[]));
      setMore(!error && data.length === 30);
    }, query ? 300 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, filter, version]);

  const loadMore = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("team_find_members", { _query: query, _filter: filter, _offset: members?.length ?? 0 });
    setBusy(false);
    if (error) return toast.error("Couldn't load more. Try again.");
    setMembers((current) => [...(current ?? []), ...(data as Member[]).filter((m) => !current?.some((c) => c.id === m.id))]);
    setMore(data.length === 30);
  };
  const run = async (name: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const worked = await change(name, args, done);
    setBusy(false);
    if (worked) { setChosen(null); reload(); }
  };
  const open = (member: Member) => { setReason(""); setLength("1"); setChosen(member); };

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="Search by name or username" aria-label="Search members" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="flex gap-2">
        {FILTERS.map((f) => <Button key={f.id} size="sm" variant={filter === f.id ? "default" : "secondary"} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</Button>)}
      </div>
      {members === undefined ? <Loading /> : members === null ? <Failed retry={reload} /> : members.length === 0 ? <Empty>Nobody found.</Empty> : members.map((member) => (
        <PersonLine key={member.id} person={member} detail={<>
          Joined {new Date(member.created_at).toLocaleDateString()} · {member.posts} {member.posts === 1 ? "post" : "posts"}
          {member.reports > 0 && ` · ${member.reports} ${member.reports === 1 ? "report" : "reports"}`}
          {member.role && <b className="text-primary"> · {roleLabel(member.role)}</b>}
          {member.is_deactivated && " · deactivated"}
          {member.is_suspended && <b className="text-destructive"> · suspended {member.suspended_until ? `until ${new Date(member.suspended_until).toLocaleDateString()}` : "until lifted"}</b>}
        </>}>
          <Button size="sm" variant="secondary" aria-label={`Manage ${member.username}`} onClick={() => open(member)}>Manage</Button>
        </PersonLine>
      ))}
      {more && <Button variant="secondary" className="w-full" disabled={busy} onClick={() => void loadMore()}>Show more</Button>}

      <Dialog open={!!chosen} onOpenChange={(next) => { if (!next) setChosen(null); }}>
        {chosen && (
          <DialogContent className="max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{chosen.full_name || chosen.username}</DialogTitle>
              <DialogDescription>@{chosen.username}{chosen.role && ` · ${roleLabel(chosen.role)}`}</DialogDescription>
            </DialogHeader>
            {chosen.is_suspended ? (
              <div className="space-y-3 text-sm">
                <p>Suspended for {reasonLabel(chosen.suspension_reason ?? "other").toLowerCase()}, {chosen.suspended_until ? `until ${new Date(chosen.suspended_until).toLocaleString()}` : "until someone lifts it"}.</p>
                <Button disabled={busy} onClick={() => void run("lift_suspension", { _user_id: chosen.id }, "Suspension lifted")}>Lift suspension</Button>
              </div>
            ) : chosen.role ? (
              <p className="text-sm text-muted-foreground">Team members can't be suspended. An owner has to take them off the team first.</p>
            ) : (
              <form className="space-y-3" onSubmit={(e) => {
                e.preventDefault();
                const choice = SUSPENSIONS[Number(length)];
                void run("suspend_member", { _user_id: chosen.id, _reason: reason, _days: choice.days }, "Account suspended");
              }}>
                <h3 className="font-semibold">Suspend</h3>
                <p className="text-sm text-muted-foreground">They're told why, can't use PIXEL and can appeal. Their posts are hidden meanwhile. Primegram X isn't affected.</p>
                <div className="flex flex-wrap gap-2">
                  <select aria-label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} className={`${SELECT} min-w-0 flex-1`}>
                    <option value="" disabled>Choose a reason</option>
                    {Object.entries(REPORT_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <select aria-label="For how long" value={length} onChange={(e) => setLength(e.target.value)} className={SELECT}>
                    {SUSPENSIONS.map((choice, index) => <option key={choice.label} value={index}>{choice.label}</option>)}
                  </select>
                </div>
                <Button type="submit" variant="destructive" disabled={busy || !reason}>Suspend @{chosen.username}</Button>
              </form>
            )}
            {role === "owner" && !chosen.is_suspended && !chosen.is_deactivated && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="font-semibold">Role on the PIXEL team</h3>
                <RoleSelect person={chosen} role={chosen.role} busy={busy} onChange={(next) => void run("set_team_role", { _user_id: chosen.id, _role: next }, next ? `Now ${roleLabel(next).toLowerCase()}` : "Taken off the team")} />
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function RoleSelect({ person, role, busy, onChange }: { person: PersonRow; role: TeamRole | null; busy: boolean; onChange: (role: TeamRole | null) => void }) {
  return (
    <select aria-label={`Role of ${person.username}`} className={SELECT} disabled={busy} value={role ?? ""} onChange={(e) => {
      const next = (e.target.value || null) as TeamRole | null;
      const question = next ? `Make @${person.username} ${next === "moderator" ? "a" : "an"} ${next}? They will be able to do this: ${TEAM_ROLES.find((r) => r.role === next)!.can.toLowerCase()}.` : `Take @${person.username} off the team?`;
      if (window.confirm(question)) onChange(next);
    }}>
      <option value="">Not on the team</option>
      {TEAM_ROLES.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
    </select>
  );
}

// ── Announcements ──────────────────────────────────────────────────────────
interface Announcement { id: string; title: string; body: string; created_at: string; ends_at: string | null }

function Announcements() {
  const [items, setItems] = useState<Announcement[] | null>();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.from("announcements").select("id, title, body, created_at, ends_at").order("created_at", { ascending: false }).limit(50);
    if (error) console.error("[admin] Could not load announcements", error);
    setItems(error ? null : (data as Announcement[]));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const publish = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm("Show this to everyone on PIXEL?")) return;
    setBusy(true);
    if (await change("announce", { _title: title, _body: body, _days: days ? Number(days) : null }, "Announcement is live")) { setTitle(""); setBody(""); void load(); }
    setBusy(false);
  };
  const end = async (id: string) => { setBusy(true); if (await change("end_announcement", { _id: id }, "Announcement ended")) void load(); setBusy(false); };
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <form onSubmit={(e) => void publish(e)} className="space-y-3">
          <p className="text-sm text-muted-foreground">Appears at the top of everyone's Home page. People can close it. Only the newest one shows.</p>
          <div className="space-y-1"><Label htmlFor="news-title">Title</Label><Input id="news-title" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="news-body">Message (optional)</Label><Textarea id="news-body" maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Show for" className={SELECT} value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="1">For 1 day</option><option value="7">For 7 days</option><option value="30">For 30 days</option><option value="">Until I end it</option>
            </select>
            <Button type="submit" disabled={busy || !title.trim()}>Publish</Button>
          </div>
        </form>
      </Card>
      {items === undefined ? <Loading /> : items === null ? <Failed retry={() => void load()} /> : items.length === 0 ? <Empty>No announcements yet.</Empty> : items.map((item) => {
        const live = !item.ends_at || new Date(item.ends_at).getTime() > Date.now();
        return (
          <Card key={item.id} className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="break-words font-semibold">{item.title}</p>
              {item.body && <p className="whitespace-pre-wrap break-words text-sm">{item.body}</p>}
              <p className="mt-1 text-xs text-muted-foreground">{live ? (item.ends_at ? `Showing until ${new Date(item.ends_at).toLocaleString()}` : "Showing until you end it") : `Ended ${new Date(item.ends_at!).toLocaleString()}`}</p>
            </div>
            {live && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void end(item.id)}>End</Button>}
          </Card>
        );
      })}
    </div>
  );
}

// ── Team ───────────────────────────────────────────────────────────────────
interface TeamMember extends PersonRow { role: TeamRole; two_factor: boolean }

function Team({ role }: { role: TeamRole }) {
  const [team, setTeam] = useState<TeamMember[] | null>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc("team_members");
    if (error) console.error("[admin] Could not load the team", error);
    setTeam(error ? null : (data as TeamMember[]));
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (team === undefined) return <Loading />;
  if (!team) return <Failed retry={() => void load()} />;
  return (
    <div className="space-y-3">
      <Card className="space-y-1 p-4 text-sm">
        {TEAM_ROLES.map((r) => <p key={r.role}><b>{r.label}:</b> {r.can}</p>)}
        <p className="pt-2 text-muted-foreground">{role === "owner" ? <>To add someone, find them in <Link to="/admin/members" className="underline">Members</Link> and choose Manage.</> : "Only an owner can change the team."}</p>
      </Card>
      {team.map((person) => (
        <PersonLine key={person.id} person={person} detail={person.two_factor ? "Two-factor on" : <span className="text-amber-400">Two-factor off</span>}>
          {role === "owner"
            ? <RoleSelect person={person} role={person.role} busy={busy} onChange={async (next) => {
              setBusy(true);
              if (await change("set_team_role", { _user_id: person.id, _role: next }, next ? `Now ${roleLabel(next).toLowerCase()}` : "Taken off the team")) await load();
              setBusy(false);
            }} />
            : <span className="text-sm font-medium">{roleLabel(person.role)}</span>}
        </PersonLine>
      ))}
    </div>
  );
}

// ── Log ────────────────────────────────────────────────────────────────────
interface LogEntry {
  id: string; created_at: string; admin_id: string | null; admin_username: string | null; target_user_id: string | null; target_username: string | null;
  action: string; content_type: string | null; note: string | null;
}
const Name = ({ id, username }: { id: string | null; username: string | null }) =>
  id && username ? <Link to={`/profile/${id}`} className="font-semibold hover:underline">@{username}</Link> : <span>a deleted account</span>;

function Log() {
  const [entries, setEntries] = useState<LogEntry[] | null>();
  const [more, setMore] = useState(false);
  const load = useCallback(async (offset: number) => {
    const { data, error } = await db.rpc("team_log", { _offset: offset });
    if (error) {
      console.error("[admin] Could not load the log", error);
      if (offset) toast.error("Couldn't load more. Try again."); else setEntries(null);
      return;
    }
    setEntries((current) => (offset ? [...(current ?? []), ...(data as LogEntry[]).filter((e) => !current?.some((c) => c.id === e.id))] : (data as LogEntry[])));
    setMore(data.length === 50);
  }, []);
  useEffect(() => { void load(0); }, [load]);
  if (entries === undefined) return <Loading />;
  if (!entries) return <Failed retry={() => void load(0)} />;
  if (!entries.length) return <Empty>Nothing has been done yet.</Empty>;
  return (
    <div className="space-y-3">
      <Card className="divide-y divide-border">
        {entries.map((entry) => {
          const aboutSomeone = !entry.action.includes("announce");
          return (
            <div key={entry.id} className="px-4 py-3 text-sm">
              <p><Name id={entry.admin_id} username={entry.admin_username} /> {describeAction(entry)} {aboutSomeone && <Name id={entry.target_user_id} username={entry.target_username} />}</p>
              <p className="text-xs text-muted-foreground">{entry.note && `${entry.action === "suspend" ? describeNote(entry.note) : entry.note} · `}{new Date(entry.created_at).toLocaleString()}</p>
            </div>
          );
        })}
      </Card>
      {more && <Button variant="secondary" className="w-full" onClick={() => void load(entries.length)}>Show more</Button>}
    </div>
  );
}

const Admin = () => {
  const { section } = useParams();
  switch (section) {
    case undefined: return <AdminLayout title="Admin" subtitle="How PIXEL is doing, and what needs you.">{() => <Overview />}</AdminLayout>;
    case "members": return <AdminLayout title="Members" subtitle="Find someone, suspend them or give them a role.">{(role) => <Members role={role} />}</AdminLayout>;
    case "announcements": return <AdminLayout title="Announcements" subtitle="Tell everyone on PIXEL something." needs="admin">{() => <Announcements />}</AdminLayout>;
    case "team": return <AdminLayout title="Team" subtitle="Who helps run PIXEL." needs="admin">{(role) => <Team role={role} />}</AdminLayout>;
    case "log": return <AdminLayout title="Log" subtitle="Everything the team has done, newest first." needs="admin">{() => <Log />}</AdminLayout>;
    default: return <Navigate to="/admin" replace />;
  }
};

export default Admin;
