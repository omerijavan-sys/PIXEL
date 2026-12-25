import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

const SEEN_KEY = "pixel-announcement-seen";

/** The newest announcement from the PIXEL team, until this device closes it. */
export function AnnouncementBanner() {
  const { user } = useAuth();
  const [news, setNews] = useState<{ id: string; title: string; body: string } | null>(null);
  useEffect(() => {
    if (!user) { setNews(null); return; }
    let active = true;
    void db.from("announcements").select("id, title, body").or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`)
      .order("created_at", { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { if (active) setNews(data && data.id !== localStorage.getItem(SEEN_KEY) ? data : null); });
    return () => { active = false; };
  }, [user]);
  if (!news) return null;
  return (
    <section aria-label={tr("Announcement")} className="mt-4 flex items-start gap-3 rounded-2xl border border-fuchsia-400/30 bg-gradient-to-r from-fuchsia-500/20 to-amber-400/10 p-4">
      <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-fuchsia-300" />
      <div className="min-w-0 flex-1">
        <p className="break-words font-semibold">{news.title}</p>
        {news.body && <p className="whitespace-pre-wrap break-words text-sm text-zinc-300">{news.body}</p>}
      </div>
      <button aria-label={tr("Close announcement")} className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
        onClick={() => { localStorage.setItem(SEEN_KEY, news.id); setNews(null); }}><X className="h-4 w-4" /></button>
    </section>
  );
}
