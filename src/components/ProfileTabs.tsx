import { ReactNode, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BriefcaseBusiness, Cake, Clapperboard, GraduationCap, Heart, Home, Image as ImageIcon, Link2, ListVideo, MapPin, Play, Plus, Users } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { Button } from "@/components/ui/button";
import { SeriesForm } from "@/components/SeriesDialogs";
import { useAuth } from "@/contexts/AuthContext";
import { seriesOf, type SeriesInList } from "@/lib/series";
import { db } from "@/lib/db";
import { dateLocale, tr, trRich } from "@/lib/i18n";

type Tab = "posts" | "about" | "friends" | "photos" | "reels" | "series";
type Exp = { id: string; experience_type: string; title: string; organization: string; start_date: string | null; end_date: string | null };
type Post = { id: string; image_url: string | null; video_url?: string | null; media_type?: string | null };

interface Props {
  profileId: string;
  canSee: boolean;
  bio?: string | null;
  website?: string | null;
  joined: string;
  followers: number;
  following: number;
  details: { current_city: string; hometown: string; relationship_status: string } | null;
  experiences: Exp[];
  posts: Post[];
  children: ReactNode;
}

const TABS: { id: Tab; label: string }[] = [
  { id: "posts", label: tr("Posts") }, { id: "about", label: tr("About") }, { id: "friends", label: tr("Friends") },
  { id: "photos", label: tr("Photos") }, { id: "reels", label: tr("Reels") }, { id: "series", label: tr("Series") },
];

type Person = { id: string; username: string; full_name: string | null; avatar_url: string | null };

export function ProfileTabs({ profileId, canSee, bio, website, joined, followers, following, details, experiences, posts, children }: Props) {
  const navigate = useNavigate();
  const mine = useAuth().user?.id === profileId;
  const [tab, setTab] = useState<Tab>("posts");
  const [friends, setFriends] = useState<Person[]>([]);
  const [reels, setReels] = useState<{ id: string; video_url: string; thumbnail_url: string | null }[]>([]);
  const [series, setSeries] = useState<SeriesInList[]>([]);
  const [starting, setStarting] = useState(false);
  const [highlights, setHighlights] = useState<{ id: string; title: string }[]>([]);

  useEffect(() => {
    let cancelled = false;
    seriesOf(profileId).then((list) => { if (!cancelled) setSeries(list); }, (error) => console.error("[profile] Could not load series", error));
    void Promise.all([
      db.from("friendships").select("user_low_id, user_high_id").or(`user_low_id.eq.${profileId},user_high_id.eq.${profileId}`).limit(60)
        .then(async ({ data: fr }) => {
          const ids = (fr ?? []).map((f: { user_low_id: string; user_high_id: string }) => (f.user_low_id === profileId ? f.user_high_id : f.user_low_id));
          if (!ids.length) return [] as Person[];
          const { data } = await db.from("profiles").select("id, username, full_name, avatar_url").in("id", ids);
          return ((data ?? []) as Person[]).sort((a, b) => (a.full_name || a.username).localeCompare(b.full_name || b.username));
        }),
      db.from("reels").select("id, video_url, thumbnail_url").eq("user_id", profileId).order("created_at", { ascending: false }).limit(30),
      db.from("story_highlights").select("id, title").eq("owner_id", profileId).order("created_at", { ascending: false }).limit(12),
    ]).then(([f, r, h]) => {
      if (cancelled) return;
      setFriends(f);
      setReels(r.data ?? []);
      setHighlights(h.data ?? []);
    });
    return () => { cancelled = true; };
  }, [profileId]);

  const photos = posts.filter((p) => p.image_url && p.media_type !== "video");
  const joinedText = new Date(joined).toLocaleDateString(dateLocale, { month: "long", year: "numeric" });

  const intro = (
    <Card className="space-y-2.5 p-4 text-sm">
      <h2 className="text-base font-bold">{tr("Intro")}</h2>
      {bio && <p className="text-center">{bio}</p>}
      {experiences.slice(0, 3).map((e) => (
        <p key={e.id} className="flex items-center gap-2">
          {e.experience_type === "work" ? <BriefcaseBusiness className="h-4 w-4 text-muted-foreground" /> : <GraduationCap className="h-4 w-4 text-muted-foreground" />}
          <span>{trRich(e.experience_type === "work" ? "Works as <b>{title}</b> at <b>{place}</b>" : "Studied <b>{title}</b> at <b>{place}</b>", { b: (t) => <b>{t}</b> }, { title: e.title, place: e.organization })}</span>
        </p>
      ))}
      {details?.current_city && <p className="flex items-center gap-2"><Home className="h-4 w-4 text-muted-foreground" /><span>{trRich("Lives in <b>{place}</b>", { b: (t) => <b>{t}</b> }, { place: details.current_city })}</span></p>}
      {details?.hometown && <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-muted-foreground" /><span>{trRich("From <b>{place}</b>", { b: (t) => <b>{t}</b> }, { place: details.hometown })}</span></p>}
      {details && details.relationship_status !== "prefer_not_to_say" && (
        <p className="flex items-center gap-2 capitalize"><Heart className="h-4 w-4 text-muted-foreground" />{details.relationship_status.replace(/_/g, " ")}</p>
      )}
      <p className="flex items-center gap-2"><Cake className="h-4 w-4 text-muted-foreground" />{tr("Joined {joinedText}", { joinedText })}</p>
      <p className="flex items-center gap-2"><Users className="h-4 w-4 text-muted-foreground" /><span>{trRich("Followed by <b>{followers}</b> · Following <b>{following}</b>", { b: (t) => <b>{t}</b> }, { followers, following })}</span></p>
      {website && <a href={website} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-primary hover:underline"><Link2 className="h-4 w-4" />{website}</a>}
    </Card>
  );

  const friendsList = (list: Person[]) => (
    <div className="space-y-1">
      {list.map((f) => (
        <Link key={f.id} to={`/profile/${f.id}`} className="flex items-center gap-3 rounded-lg p-2 hover:bg-accent/30">
          <Avatar className="h-12 w-12 shrink-0">
            <AvatarImage src={f.avatar_url ?? undefined} alt="" className="object-cover" />
            <AvatarFallback className="text-lg">{(f.full_name || f.username)[0]?.toUpperCase()}</AvatarFallback>
          </Avatar>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{f.full_name || f.username}</span>
            <span className="block truncate text-xs text-muted-foreground">&lrm;@{f.username}</span>
          </span>
        </Link>
      ))}
    </div>
  );

  return (
    <div>
      {highlights.length > 0 && (
        <div className="mb-4 flex gap-4 overflow-x-auto pb-1 scrollbar-hide">
          {highlights.map((h) => (
            <Link key={h.id} to="/home?stories=highlights" className="flex w-16 shrink-0 flex-col items-center gap-1">
              <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-primary bg-muted"><Heart className="h-5 w-5 text-primary" /></span>
              <span className="w-full truncate text-center text-[11px]">{h.title}</span>
            </Link>
          ))}
        </div>
      )}

      <div id="profile-tabs" className="sticky top-0 z-20 -mx-4 mb-4 flex overflow-x-auto border-b bg-background/95 px-2 backdrop-blur scrollbar-hide">
        {TABS.filter((t) => t.id !== "series" || mine || series.length > 0).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`relative shrink-0 px-4 py-3 text-sm font-semibold ${tab === t.id ? "text-primary" : "text-muted-foreground"}`}>
            {t.label}
            {t.id === "friends" && friends.length > 0 && <span className="ms-1 text-xs font-normal">{friends.length}</span>}
            {tab === t.id && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded bg-primary" />}
          </button>
        ))}
      </div>

      {tab === "posts" && (
        <div className="space-y-4">
          {friends.length > 0 && (
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between"><h2 className="text-base font-bold">{tr("Friends")} <span className="text-xs font-normal text-muted-foreground">{friends.length}</span></h2>
                <button className="text-sm text-primary" onClick={() => setTab("friends")}>{tr("See all")}</button></div>
              {friendsList(friends.slice(0, 3))}
            </Card>
          )}
          {photos.length > 0 && canSee && (
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between"><h2 className="text-base font-bold">{tr("Photos")}</h2>
                <button className="text-sm text-primary" onClick={() => setTab("photos")}>{tr("See all")}</button></div>
              <div className="grid grid-cols-3 gap-1 overflow-hidden rounded-lg">
                {photos.slice(0, 6).map((p) => <ProtectedImage key={p.id} src={p.image_url!} bucket="posts" alt="" className="aspect-square w-full object-cover" />)}
              </div>
            </Card>
          )}
          {children}
        </div>
      )}

      {tab === "about" && (
        <div className="space-y-4">
          {intro}
          {experiences.length > 3 && (
            <Card className="space-y-2 p-4 text-sm">
              <h2 className="text-base font-bold">{tr("Work and education")}</h2>
              {experiences.map((e) => <p key={e.id}><b>{e.title}</b> · {e.organization}</p>)}
            </Card>
          )}
        </div>
      )}

      {tab === "friends" && (friends.length ? <Card className="p-2">{friendsList(friends)}</Card> : <p className="py-12 text-center text-muted-foreground"><Users className="mx-auto mb-2 h-8 w-8" />{tr("No friends to show yet.")}</p>)}

      {tab === "photos" && (canSee && photos.length ? (
        <div className="grid grid-cols-3 gap-1">
          {photos.map((p) => <ProtectedImage key={p.id} src={p.image_url!} bucket="posts" alt="" className="aspect-square w-full object-cover" />)}
        </div>
      ) : <p className="py-12 text-center text-muted-foreground"><ImageIcon className="mx-auto mb-2 h-8 w-8" />{tr("No photos yet.")}</p>)}

      {tab === "reels" && (reels.length ? (
        <div className="grid grid-cols-3 gap-1">
          {reels.map((r) => (
            <Link key={r.id} to={`/reels/${r.id}`} className="relative aspect-[9/16] overflow-hidden rounded bg-muted">
              <ProtectedVideo src={r.video_url} bucket="reels" className="h-full w-full object-cover" muted />
              <Play className="absolute end-1.5 top-1.5 h-4 w-4 text-white drop-shadow" />
            </Link>
          ))}
        </div>
      ) : <p className="py-12 text-center text-muted-foreground"><Clapperboard className="mx-auto mb-2 h-8 w-8" />{tr("No reels yet.")}</p>)}

      {tab === "series" && (
        <div className="space-y-2">
          {mine && <Button variant="secondary" className="w-full" onClick={() => setStarting(true)}><Plus className="me-2 h-4 w-4" />{tr("Start a new series")}</Button>}
          {series.map((one) => (
            <Link key={one.id} to={`/series/${one.id}`} className="flex items-center gap-3 rounded-xl border bg-card p-3 hover:bg-accent/30">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary"><ListVideo className="h-6 w-6" /></span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{one.title}</span>
                <span className="block text-sm text-muted-foreground">{one.count === 1 ? tr("1 episode") : tr("{count} episodes", { count: one.count })}</span>
              </span>
            </Link>
          ))}
          {!series.length && <p className="py-12 text-center text-muted-foreground"><ListVideo className="mx-auto mb-2 h-8 w-8" />{tr("Post videos as episodes that people watch in order.")}</p>}
        </div>
      )}
      {starting && <SeriesForm userId={profileId} onClose={() => setStarting(false)} onSaved={(id) => navigate(`/series/${id}`)} />}
    </div>
  );
}
