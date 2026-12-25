import { openedForNew } from "@/lib/open-on-arrival";
import { shortEventTime } from "@/lib/dates";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { InviteFriends } from "@/components/InviteFriends";
import { shareUrl } from "@/lib/app-url";
import { ArrowLeft, Bell, Link2, MapPin, Plus, UserPlus, Users } from "lucide-react";
import { format } from "date-fns";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { deleteMyContent } from "@/lib/delete-content";
import { withPhotos } from "@/lib/upload-photos";
import { PhotoPicker } from "@/components/PhotoPicker";
import { GuestList } from "@/components/GuestList";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { tr } from "@/lib/i18n";

const PRIVACY: Record<string, string> = { public: tr("Public"), friends: tr("Friends only"), private: tr("Private") };
interface EventRow { id: string; host_id: string; title: string; description: string; location: string; starts_at: string; ends_at: string | null; privacy: string; image_url: string | null }
interface Rsvp { event_id: string; user_id: string; status: string }

export default function Events() {
  const { user } = useAuth();
  const { eventId } = useParams();
  const [loaded, setLoaded] = useState(false);
  const [inviting, setInviting] = useState<EventRow | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [rsvps, setRsvps] = useState<Rsvp[]>([]);
  const [tab, setTab] = useState<"upcoming" | "mine" | "past">("upcoming");
  const [open, setOpen] = useState(openedForNew);
  const [form, setForm] = useState({ title: "", description: "", location: "", starts_at: "", privacy: "public" });

  const [cover, setCover] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [guestsOf, setGuestsOf] = useState<EventRow | null>(null);

  const load = useCallback(async () => {
    const recent = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();
    // What is coming up first, then the latest that are over.
    const lists = await Promise.all(eventId ? [db.from("events").select("*").eq("id", eventId)] : [
      db.from("events").select("*").gte("starts_at", recent).order("starts_at", { ascending: true }).limit(100),
      db.from("events").select("*").lt("starts_at", recent).order("starts_at", { ascending: false }).limit(50),
    ]);
    const e = lists.flatMap(({ data }) => (data ?? []) as EventRow[]);
    const { data: r } = e.length ? await db.from("event_rsvps").select("event_id, user_id, status").in("event_id", e.map((event) => event.id)) : { data: [] };
    setEvents(e);
    setRsvps((r ?? []) as Rsvp[]);
    setLoaded(true);
  }, [eventId]);
  useEffect(() => { setLoaded(false); void load(); }, [load, user?.id]);

  const create = async () => {
    if (!user) return toast.info(tr("Sign in to create events"));
    if (!form.title.trim() || !form.starts_at) return toast.error(tr("Add a title and a start time"));
    setSaving(true);
    try {
      const { data, error } = await withPhotos(user.id, cover, (urls) => db.from("events").insert({ ...form, title: form.title.trim(), starts_at: new Date(form.starts_at).toISOString(), image_url: urls[0] ?? null, host_id: user.id }).select("id").single());
      if (error || !data) throw error;
      await db.from("event_rsvps").upsert({ event_id: data.id, user_id: user.id, status: "going" });
    } catch (error) { return void toast.error(errMessage(error)); } finally { setSaving(false); }
    setCover([]); setOpen(false); setForm({ title: "", description: "", location: "", starts_at: "", privacy: "public" });
    toast.success(tr("Event created")); void load();
  };

  const respond = async (event: EventRow, status: string) => {
    if (!user) return toast.info(tr("Sign in to respond"));
    const mine = rsvps.find((r) => r.event_id === event.id && r.user_id === user.id);
    const undo = mine?.status === status;
    // On a private event the row is the invitation, so removing it would lock the guest out.
    const keepInvite = event.privacy === "private" && event.host_id !== user.id;
    const { error } = undo && !keepInvite
      ? await db.from("event_rsvps").delete().eq("event_id", event.id).eq("user_id", user.id)
      : await db.from("event_rsvps").upsert({ event_id: event.id, user_id: user.id, status: undo ? "declined" : status });
    if (error) return toast.error(errMessage(error));
    void load();
  };

  const remove = async (id: string) => {
    if (!window.confirm(tr("Delete this event? Guests won't see it any more."))) return;
    try { await deleteMyContent("event", id); } catch (error) { return void toast.error(errMessage(error)); }
    void load();
  };

  const now = Date.now();
  const shown = events.filter((e) => {
    if (eventId) return true;
    const upcoming = new Date(e.ends_at ?? e.starts_at).getTime() >= now - 6 * 3600_000;
    if (tab === "past") return !upcoming;
    if (tab === "mine") return e.host_id === user?.id || rsvps.some((r) => r.event_id === e.id && r.user_id === user?.id && r.status !== "declined");
    return upcoming;
  });

  return (
    <PageLayout title={eventId ? tr("Event") : tr("Events")} subtitle={eventId ? undefined : tr("Find things to do and invite your friends")}
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> {tr("Create")}</Button>}>
      {eventId ? <Link to="/events" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="h-4 w-4" />{tr("All events")}</Link> : <div className="flex flex-wrap gap-2">
        {(["upcoming", "mine", "past"] as const).map((t) => (
          <Button key={t} size="sm" variant={tab === t ? "default" : "secondary"} onClick={() => setTab(t)}>
            {t === "upcoming" ? tr("Upcoming") : t === "mine" ? tr("Your events") : tr("Past")}
          </Button>
        ))}
      </div>}
      {!loaded && <Empty>{tr("Loading…")}</Empty>}
      {loaded && shown.length === 0 && <Empty>
        {!eventId ? tr("No events here yet.") : <>{tr("This event isn't available. It may have been deleted, or it's invite-only.")}
          {!user && <> <Link to={`/auth?next=${encodeURIComponent(`/events/${eventId}`)}`} className="text-primary underline">{tr("Sign in")}</Link> {tr("to check.")}</>}</>}
      </Empty>}
      {shown.map((e) => {
        const mine = rsvps.find((r) => r.event_id === e.id && r.user_id === user?.id)?.status;
        const going = rsvps.filter((r) => r.event_id === e.id && r.status === "going").length;
        const invited = rsvps.filter((r) => r.event_id === e.id && r.status === "invited").length;
        const interested = rsvps.filter((r) => r.event_id === e.id && r.status === "interested").length;
        return (
          <Card key={e.id} className="space-y-2 overflow-hidden p-4">
            {e.image_url && <Link to={`/events/${e.id}`} className="-mx-4 -mt-4 mb-3 block aspect-[16/9] bg-white/5"><ProtectedImage src={e.image_url} bucket="posts" alt={e.title} loading="lazy" className="h-full w-full object-cover" /></Link>}
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase text-fuchsia-300">{shortEventTime(new Date(e.starts_at))}</p>
                <h2 className="text-lg font-semibold"><Link to={`/events/${e.id}`} className="hover:underline">{e.title}</Link></h2>
              </div>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs capitalize">{PRIVACY[e.privacy] ?? e.privacy}</span>
            </div>
            {e.location && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{e.location}</p>}
            {e.description && <p className="text-sm">{e.description}</p>}
            <button type="button" disabled={!going && !interested && !(e.host_id === user?.id && invited)} onClick={() => setGuestsOf(e)} className="flex items-center gap-1 text-start text-xs text-muted-foreground enabled:hover:text-foreground enabled:hover:underline"><Users className="h-3.5 w-3.5" />{tr("{going} going · {interested} interested{host_id}", { going, interested, host_id: e.host_id === user?.id && invited > 0 && tr(" · {invited} invited", { invited }) })}</button>
            {(mine === "going" || mine === "interested") && new Date(e.starts_at).getTime() > now && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Bell className="h-3.5 w-3.5" />{tr("We'll remind you a day and an hour before.")}</p>}
            {mine === "invited" && <p className="text-sm font-medium text-fuchsia-300">{tr("You're invited. Are you going?")}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={mine === "going" ? "default" : "secondary"} onClick={() => void respond(e, "going")}>{mine === "going" ? tr("✓ Going") : tr("Going")}</Button>
              <Button size="sm" variant={mine === "interested" ? "default" : "secondary"} onClick={() => void respond(e, "interested")}>{mine === "interested" ? tr("★ Interested") : tr("Interested")}</Button>
              {mine === "invited" && <Button size="sm" variant="secondary" onClick={() => void respond(e, "declined")}>{tr("Can't go")}</Button>}
              {e.host_id === user?.id && <Button size="sm" variant="secondary" onClick={() => setInviting(e)}><UserPlus className="me-1 h-4 w-4" />{tr("Invite friends")}</Button>}
              <Button size="sm" variant="ghost" onClick={async () => {
                const url = shareUrl(`/events/${e.id}`);
                try { await navigator.clipboard.writeText(`${e.title} — ${format(new Date(e.starts_at), "PPp")} ${url}`); toast.success(e.privacy === "private" ? tr("Link copied. Only people you invite can open it.") : tr("Event link copied")); } catch { toast.info(url); }
              }}><Link2 className="me-1 h-4 w-4" />{tr("Copy link")}</Button>
              {e.host_id === user?.id && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(e.id)}>{tr("Delete")}</Button>}
              <ReportButton type="event" id={e.id} ownerId={e.host_id} />
            </div>
          </Card>
        );
      })}
      {guestsOf && <GuestList title={guestsOf.title} isHost={guestsOf.host_id === user?.id} rsvps={rsvps.filter((r) => r.event_id === guestsOf.id)} onClose={() => setGuestsOf(null)} />}
      {inviting && user && <InviteFriends eventId={inviting.id} title={inviting.title} hostId={user.id}
        already={new Set(rsvps.filter((r) => r.event_id === inviting.id).map((r) => r.user_id))}
        onClose={() => setInviting(null)} onInvited={() => void load()} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("Create event")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <PhotoPicker files={cover} onChange={setCover} max={1} disabled={saving} />
            <Input placeholder={tr("Event name")} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input type="datetime-local" aria-label={tr("Starts")} value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
            <Input placeholder={tr("Location")} maxLength={200} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <Textarea placeholder={tr("Details")} maxLength={4000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <select aria-label={tr("Privacy")} className="w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={form.privacy} onChange={(e) => setForm({ ...form, privacy: e.target.value })}>
              <option value="public" className="text-black">{tr("Public")}</option>
              <option value="friends" className="text-black">{tr("Friends only")}</option>
              <option value="private" className="text-black">{tr("Private (invited only)")}</option>
            </select>
            <Button className="w-full" disabled={saving} onClick={() => void create()}>{saving ? tr("Publishing…") : tr("Create event")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
