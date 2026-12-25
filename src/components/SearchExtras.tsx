import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Briefcase, CalendarDays, Clapperboard, Flag, Hash, Store, UsersRound } from "lucide-react";
import { db } from "@/lib/db";
import { tr, trText } from "@/lib/i18n";

interface Hit { to: string; label: string; sub: string; icon: typeof Flag }

/** Search results beyond people and posts: hashtags, groups, Pages, reels, events, Marketplace and jobs. */
export function SearchExtras({ query }: { query: string }) {
  const [hits, setHits] = useState<Hit[]>([]);
  useEffect(() => {
    const q = query.trim().replace(/[%,()_\\]/g, "");
    if (q.length < 2) { setHits([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const [pages, events, items, jobs, groups, reels] = await Promise.all([
        db.from("pages").select("id, name, category").ilike("name", `%${q}%`).limit(5),
        db.from("events").select("id, title, location").ilike("title", `%${q}%`).limit(5),
        db.from("marketplace_listings").select("id, title, price, currency").ilike("title", `%${q}%`).eq("status", "active").limit(5),
        db.from("job_listings").select("id, title, company").ilike("title", `%${q}%`).limit(5),
        db.from("community_groups").select("id, name, privacy").ilike("name", `%${q}%`).limit(5),
        db.from("reels").select("id, caption, profiles:user_id(username)").ilike("caption", `%${q}%`).order("created_at", { ascending: false }).limit(5),
      ]);
      if (cancelled) return;
      const tag = q.replace(/^#/, "").replace(/\s+/g, "");
      setHits([
        ...(tag ? [{ to: `/tag/${encodeURIComponent(tag.toLowerCase())}`, label: `#${tag}`, sub: tr("Hashtag"), icon: Hash }] : []),
        ...((groups.data ?? []) as { id: string; name: string; privacy: string }[]).map((g) => ({ to: `/groups/${g.id}`, label: g.name, sub: g.privacy === "private" ? tr("Private group") : tr("Public group"), icon: UsersRound })),
        ...((pages.data ?? []) as { id: string; name: string; category: string }[]).map((p) => ({ to: `/pages/${p.id}`, label: p.name, sub: tr("Page · {trText}", { trText: trText(p.category) }), icon: Flag })),
        ...((reels.data ?? []) as unknown as { id: string; caption: string; profiles: { username: string } | null }[]).map((r) => ({ to: `/reels/${r.id}`, label: r.caption, sub: tr("Reel · @{username}", { username: r.profiles?.username ?? tr("user") }), icon: Clapperboard })),
        ...((events.data ?? []) as { id: string; title: string; location: string }[]).map((e) => ({ to: `/events/${e.id}`, label: e.title, sub: (e.location ? tr("Event · {location}", { location: e.location }) : tr("Event")), icon: CalendarDays })),
        ...((items.data ?? []) as { id: string; title: string; price: number; currency: string }[]).map((i) => ({ to: `/marketplace?item=${i.id}`, label: i.title, sub: tr("Marketplace · {currency} {Number}", { currency: i.currency, Number: Number(i.price).toLocaleString() }), icon: Store })),
        ...((jobs.data ?? []) as { id: string; title: string; company: string }[]).map((j) => ({ to: "/jobs", label: j.title, sub: tr("Job · {company}", { company: j.company }), icon: Briefcase })),
      ]);
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  if (hits.length === 0) return null;
  return (
    <div className="mb-4 space-y-1 rounded-2xl liquid-glass p-2">
      <p className="px-2 pt-1 text-xs uppercase tracking-wide text-muted-foreground">{tr("Also on PIXEL")}</p>
      {hits.map((h, i) => (
        <Link key={i} to={h.to} className="flex items-center gap-3 rounded-xl p-2 hover:bg-white/10">
          <h.icon className="h-4 w-4 text-fuchsia-300" />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{h.label}</span><span className="block truncate text-xs text-muted-foreground">{h.sub}</span></span>
        </Link>
      ))}
    </div>
  );
}
