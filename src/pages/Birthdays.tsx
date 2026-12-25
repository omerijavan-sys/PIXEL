import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Cake } from "lucide-react";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { PostCard } from "@/components/PostCard";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DateInput } from "@/components/DateInput";
import { useAuth } from "@/contexts/AuthContext";
import { todayIso } from "@/lib/dates";
import { db, errMessage } from "@/lib/db";
import { normalizePosts, queryPosts, type FeedPost } from "@/lib/posts";
import { tr } from "@/lib/i18n";

interface Birthday { id: string; username: string; full_name: string | null; avatar_url: string | null; birthday: string; days_until: number }

export default function Birthdays() {
  const { user } = useAuth();
  const [upcoming, setUpcoming] = useState<Birthday[]>([]);
  const [memories, setMemories] = useState<FeedPost[]>([]);
  const [mine, setMine] = useState({ birthday: "", visibility: "friends" });

  useEffect(() => {
    if (!user) return;
    void db.rpc("get_upcoming_birthdays", { _days: 45 }).then(({ data }) => setUpcoming((data ?? []) as Birthday[]));
    void db.from("birthdays").select("birthday, visibility").eq("user_id", user.id).maybeSingle().then(({ data }) => {
      if (data) setMine(data);
    });
    // "On this day": my own posts from earlier years that share today's month and day.
    void queryPosts().eq("user_id", user.id).order("created_at", { ascending: false }).limit(500).then(({ data }) => {
      const today = new Date();
      setMemories(normalizePosts(data).filter((p) => {
        const d = new Date(p.created_at);
        return d.getMonth() === today.getMonth() && d.getDate() === today.getDate() && d.getFullYear() < today.getFullYear();
      }));
    });
  }, [user]);

  const save = async () => {
    if (!user) return;
    const { error } = mine.birthday
      ? await db.from("birthdays").upsert({ user_id: user.id, ...mine })
      : await db.from("birthdays").delete().eq("user_id", user.id);
    if (error) return toast.error(errMessage(error));
    toast.success(tr("Saved##done"));
  };

  return (
    <PageLayout title={tr("Birthdays & memories")} subtitle={tr("Celebrate friends and look back on your posts")}>
      <h2 className="font-semibold">{tr("Upcoming birthdays")}</h2>
      {upcoming.length === 0 && <Empty>{tr("No friend birthdays in the next 45 days.")}</Empty>}
      {upcoming.map((b) => (
        <Card key={b.id} className="flex items-center gap-3 p-3">
          <Avatar><AvatarImage src={b.avatar_url ?? undefined} /><AvatarFallback>{b.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
          <div className="flex-1">
            <Link to={`/profile/${b.id}`} className="font-semibold hover:underline">{b.full_name || b.username}</Link>
            <p className="text-xs text-muted-foreground">{b.days_until === 0 ? tr("Today 🎉") : b.days_until === 1 ? tr("Tomorrow") : tr("In {days_until} days", { days_until: b.days_until })}</p>
          </div>
          <Button size="sm" variant="secondary" asChild><Link to={`/messages?with=${b.id}`}><Cake className="mr-1 h-4 w-4" />{tr("Wish")}</Link></Button>
        </Card>
      ))}
      <h2 className="font-semibold">{tr("On this day")}</h2>
      {memories.length === 0 && <Empty>{tr("No memories from past years today.")}</Empty>}
      {memories.map((p) => <PostCard key={p.id} post={p} />)}
      <h2 className="font-semibold">{tr("Your birthday")}</h2>
      <Card className="space-y-3 p-4">
        <DateInput id="my-birthday" label={tr("Birthday")} min="1905-01-01" max={todayIso()} value={mine.birthday ?? ""} onChange={(birthday) => setMine((current) => ({ ...current, birthday }))} />
        <label className="block text-sm">{tr("Who is told about your birthday")}
          <select className="mt-1 w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={mine.visibility} onChange={(e) => setMine({ ...mine, visibility: e.target.value })}>
            <option value="friends" className="text-black">{tr("Friends")}</option><option value="public" className="text-black">{tr("Everyone")}</option><option value="hidden" className="text-black">{tr("Only me")}</option>
          </select>
        </label>
        <p className="text-xs text-muted-foreground">{tr("They see the day, never the year.")}</p>
        <Button onClick={() => void save()}>{tr("Save")}</Button>
      </Card>
    </PageLayout>
  );
}
