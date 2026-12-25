import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

type Person = { id: string; username: string; full_name: string | null; avatar_url: string | null };
const HEADINGS: Record<string, string> = { going: tr("Going"), interested: tr("Interested"), invited: tr("Invited") };
const MOST = 200;

/** Who is coming to an event. Only its host sees who was invited but hasn't answered. */
export function GuestList({ rsvps, title, isHost, onClose }: { rsvps: { user_id: string; status: string }[]; title: string; isHost: boolean; onClose: () => void }) {
  const [people, setPeople] = useState<Record<string, Person> | "failed" | null>(null);
  const kinds = ["going", "interested", ...(isHost ? ["invited"] : [])];
  const listed = rsvps.filter((rsvp) => kinds.includes(rsvp.status)).sort((a, b) => kinds.indexOf(a.status) - kinds.indexOf(b.status)).slice(0, MOST);
  useEffect(() => {
    let current = true;
    const ids = listed.map((rsvp) => rsvp.user_id);
    void (async () => {
      const found: Person[] = [];
      for (let start = 0; start < ids.length; start += 100) {
        const { data, error } = await db.from("profiles").select("id, username, full_name, avatar_url").in("id", ids.slice(start, start + 100)).eq("is_deactivated", false);
        if (error) { console.error("[events] Could not load guests", error); if (current) setPeople("failed"); return; }
        found.push(...((data ?? []) as Person[]));
      }
      if (current) setPeople(Object.fromEntries(found.map((person) => [person.id, person])));
    })();
    return () => { current = false; };
    // The list is read once, when it opens.
  }, []);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="glass max-h-[80vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="break-words">{tr("Guests of {title}", { title })}</DialogTitle></DialogHeader>
        {people === null ? <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin" aria-label={tr("Loading")} />
          : people === "failed" ? <p className="py-6 text-center text-sm text-muted-foreground">{tr("Couldn't load the guests. Try again.")}</p>
          : kinds.map((kind) => {
              const rows = listed.filter((rsvp) => rsvp.status === kind && people[rsvp.user_id]);
              return rows.length > 0 && (
                <section key={kind} className="space-y-1">
                  <h3 className="text-sm font-semibold text-muted-foreground">{HEADINGS[kind]} ({rows.length})</h3>
                  {rows.map(({ user_id }) => (
                    <Link key={user_id} to={`/profile/${user_id}`} className="flex items-center gap-3 rounded-xl p-2 hover:bg-white/[0.06]">
                      <Avatar className="h-10 w-10"><AvatarImage src={people[user_id].avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{people[user_id].username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                      <span className="min-w-0"><span className="block truncate text-sm font-medium">{people[user_id].full_name || people[user_id].username}</span><span className="block truncate text-xs text-muted-foreground">&lrm;@{people[user_id].username}</span></span>
                    </Link>
                  ))}
                </section>
              );
            })}
        {rsvps.length > MOST && <p className="text-center text-xs text-muted-foreground">{tr("Showing the first {count}.", { count: MOST })}</p>}
      </DialogContent>
    </Dialog>
  );
}
