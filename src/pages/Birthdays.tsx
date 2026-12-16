import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Cake } from "lucide-react";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { PostCard } from "@/components/PostCard";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { normalizePosts, queryPosts, type FeedPost } from "@/lib/posts";

interface Birthday { id: string; username: string; full_name: string | null; avatar_url: string | null; birthday: string; days_until: number }

export default function Birthdays() {
  const { user } = useAuth();
  const [upcoming, setUpcoming] = useState<Birthday[]>([]);
  const [memories, setMemories] = useState<FeedPost[]>([]);
  const [mine, setMine] = useState({ birthday: "", birthday_visibility: "friends" });

  useEffect(() => {
    if (!user) return;
    void db.rpc("get_upcoming_birthdays", { _days: 45 }).then(({ data }) => setUpcoming((data ?? []) as Birthday[]));
    void db.from("profiles").select("birthday, birthday_visibility").eq("id", user.id).maybeSingle().then(({ data }) => {
      if (data) setMine({ birthday: data.birthday ?? "", birthday_visibility: data.birthday_visibility ?? "friends" });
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
    const { error } = await db.from("profiles").update({
      birthday: mine.birthday || null, birthday_visibility: mine.birthday_visibility,
    }).eq("id", user.id);
    if (error) return toast.error(errMessage(error));
    toast.success("Saved");
  };

  return (
    <PageLayout title="Birthdays & memories" subtitle="Celebrate friends and look back on your posts">
      <h2 className="font-semibold">Upcoming birthdays</h2>
      {upcoming.length === 0 && <Empty>No friend birthdays in the next 45 days.</Empty>}
      {upcoming.map((b) => (
        <Card key={b.id} className="flex items-center gap-3 p-3">
          <Avatar><AvatarImage src={b.avatar_url ?? undefined} /><AvatarFallback>{b.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
          <div className="flex-1">
            <Link to={`/profile/${b.id}`} className="font-semibold hover:underline">{b.full_name || b.username}</Link>
            <p className="text-xs text-muted-foreground">{b.days_until === 0 ? "Today 🎉" : b.days_until === 1 ? "Tomorrow" : `In ${b.days_until} days`}</p>
          </div>
          <Button size="sm" variant="secondary" asChild><Link to={`/messages?with=${b.id}`}><Cake className="mr-1 h-4 w-4" />Wish</Link></Button>
        </Card>
      ))}
      <h2 className="font-semibold">On this day</h2>
      {memories.length === 0 && <Empty>No memories from past years today.</Empty>}
      {memories.map((p) => <PostCard key={p.id} post={p} />)}
      <h2 className="font-semibold">Your birthday</h2>
      <Card className="space-y-3 p-4">
        <label className="block text-sm">Birthday<Input type="date" value={mine.birthday} onChange={(e) => setMine({ ...mine, birthday: e.target.value })} /></label>
        <label className="block text-sm">Who can see your birthday
          <select className="mt-1 w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={mine.birthday_visibility} onChange={(e) => setMine({ ...mine, birthday_visibility: e.target.value })}>
            <option value="friends" className="text-black">Friends</option><option value="public" className="text-black">Everyone</option><option value="hidden" className="text-black">Only me</option>
          </select>
        </label>
        <Button onClick={() => void save()}>Save</Button>
      </Card>
    </PageLayout>
  );
}
