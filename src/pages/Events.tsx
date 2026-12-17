import { openedForNew } from "@/lib/open-on-arrival";
import { useCallback, useEffect, useState } from "react";
import { appUrl } from "@/lib/app-url";
import { CalendarDays, MapPin, Plus, Users } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";

interface EventRow { id: string; host_id: string; title: string; description: string; location: string; starts_at: string; ends_at: string | null; privacy: string }
interface Rsvp { event_id: string; user_id: string; status: string }

export default function Events() {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [rsvps, setRsvps] = useState<Rsvp[]>([]);
  const [tab, setTab] = useState<"upcoming" | "mine" | "past">("upcoming");
  const [open, setOpen] = useState(openedForNew);
  const [form, setForm] = useState({ title: "", description: "", location: "", starts_at: "", privacy: "public" });

  const load = useCallback(async () => {
    const [{ data: e }, { data: r }] = await Promise.all([
      db.from("events").select("*").order("starts_at", { ascending: true }).limit(100),
      db.from("event_rsvps").select("event_id, user_id, status"),
    ]);
    setEvents((e ?? []) as EventRow[]);
    setRsvps((r ?? []) as Rsvp[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!user) return toast.info("Sign in to create events");
    if (!form.title.trim() || !form.starts_at) return toast.error("Add a title and a start time");
    const { data, error } = await db.from("events").insert({ ...form, title: form.title.trim(), starts_at: new Date(form.starts_at).toISOString(), host_id: user.id }).select("id").single();
    if (error || !data) return toast.error(errMessage(error));
    await db.from("event_rsvps").upsert({ event_id: data.id, user_id: user.id, status: "going" });
    setOpen(false); setForm({ title: "", description: "", location: "", starts_at: "", privacy: "public" });
    toast.success("Event created"); void load();
  };

  const respond = async (eventId: string, status: string) => {
    if (!user) return toast.info("Sign in to respond");
    const mine = rsvps.find((r) => r.event_id === eventId && r.user_id === user.id);
    const { error } = mine?.status === status
      ? await db.from("event_rsvps").delete().eq("event_id", eventId).eq("user_id", user.id)
      : await db.from("event_rsvps").upsert({ event_id: eventId, user_id: user.id, status });
    if (error) return toast.error(errMessage(error));
    void load();
  };

  const remove = async (id: string) => {
    const { error } = await db.from("events").delete().eq("id", id);
    if (error) return toast.error(errMessage(error));
    void load();
  };

  const now = Date.now();
  const shown = events.filter((e) => {
    const upcoming = new Date(e.ends_at ?? e.starts_at).getTime() >= now - 6 * 3600_000;
    if (tab === "past") return !upcoming;
    if (tab === "mine") return e.host_id === user?.id || rsvps.some((r) => r.event_id === e.id && r.user_id === user?.id && r.status !== "declined");
    return upcoming;
  });

  return (
    <PageLayout title="Events" subtitle="Find things to do and invite your friends"
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> Create</Button>}>
      <div className="flex gap-2">
        {(["upcoming", "mine", "past"] as const).map((t) => (
          <Button key={t} size="sm" variant={tab === t ? "default" : "secondary"} onClick={() => setTab(t)}>
            {t === "upcoming" ? "Upcoming" : t === "mine" ? "Your events" : "Past"}
          </Button>
        ))}
      </div>
      {shown.length === 0 && <Empty>No events here yet.</Empty>}
      {shown.map((e) => {
        const mine = rsvps.find((r) => r.event_id === e.id && r.user_id === user?.id)?.status;
        const going = rsvps.filter((r) => r.event_id === e.id && r.status === "going").length;
        const interested = rsvps.filter((r) => r.event_id === e.id && r.status === "interested").length;
        return (
          <Card key={e.id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase text-fuchsia-300">{format(new Date(e.starts_at), "EEE, d MMM · h:mm a")}</p>
                <h2 className="text-lg font-semibold">{e.title}</h2>
              </div>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs capitalize">{e.privacy}</span>
            </div>
            {e.location && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{e.location}</p>}
            {e.description && <p className="text-sm">{e.description}</p>}
            <p className="flex items-center gap-1 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" />{going} going · {interested} interested</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={mine === "going" ? "default" : "secondary"} onClick={() => void respond(e.id, "going")}>{mine === "going" ? "✓ Going" : "Going"}</Button>
              <Button size="sm" variant={mine === "interested" ? "default" : "secondary"} onClick={() => void respond(e.id, "interested")}>{mine === "interested" ? "★ Interested" : "Interested"}</Button>
              <Button size="sm" variant="ghost" onClick={async () => {
                const url = appUrl("/events");
                try { await navigator.clipboard.writeText(`${e.title} — ${format(new Date(e.starts_at), "PPp")} ${url}`); toast.success("Invite link copied"); } catch { toast.info(url); }
              }}><CalendarDays className="mr-1 h-4 w-4" />Invite</Button>
              {e.host_id === user?.id && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(e.id)}>Delete</Button>}
            </div>
          </Card>
        );
      })}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create event</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Event name" maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input type="datetime-local" aria-label="Starts" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
            <Input placeholder="Location" maxLength={200} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <Textarea placeholder="Details" maxLength={4000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <select aria-label="Privacy" className="w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={form.privacy} onChange={(e) => setForm({ ...form, privacy: e.target.value })}>
              <option value="public" className="text-black">Public</option>
              <option value="friends" className="text-black">Friends only</option>
              <option value="private" className="text-black">Private (invited only)</option>
            </select>
            <Button className="w-full" onClick={() => void create()}>Create event</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
