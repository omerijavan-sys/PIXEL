import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PageLayout, Empty } from "@/components/PageLayout";
import { ProtectedVideo } from "@/components/ProtectedMedia";
import { Card } from "@/components/ui/card";
import { db } from "@/lib/db";

interface Clip { id: string; video_url: string; caption: string | null; user_id: string; kind: "post" | "reel"; created_at: string; profiles: { username: string } | null }

/** A single feed of every video on PIXEL, newest first. */
export default function Watch() {
  const [clips, setClips] = useState<Clip[] | null>(null);
  useEffect(() => {
    void (async () => {
      const [{ data: posts }, { data: reels }] = await Promise.all([
        db.from("posts").select("id, video_url, caption, user_id, created_at, profiles:user_id (username)").eq("media_type", "video").not("video_url", "is", null).order("created_at", { ascending: false }).limit(30),
        db.from("reels").select("id, video_url, caption, user_id, created_at, profiles:user_id (username)").order("created_at", { ascending: false }).limit(30),
      ]);
      const all = [
        ...((posts ?? []) as unknown as Omit<Clip, "kind">[]).map((c) => ({ ...c, kind: "post" as const })),
        ...((reels ?? []) as unknown as Omit<Clip, "kind">[]).map((c) => ({ ...c, kind: "reel" as const })),
      ].filter((c) => c.video_url).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      setClips(all);
    })();
  }, []);
  return (
    <PageLayout title="Watch" subtitle="Videos and reels from across PIXEL">
      {clips?.length === 0 && <Empty>No videos yet.</Empty>}
      {clips?.map((c) => (
        <Card key={`${c.kind}-${c.id}`} className="overflow-hidden">
          <ProtectedVideo src={c.video_url} bucket={c.kind === "reel" ? "reels" : "posts"} controls playsInline preload="metadata" className="max-h-[70vh] w-full bg-black" />
          <div className="p-3 text-sm">
            <Link to={`/profile/${c.user_id}`} className="font-semibold hover:underline">{c.profiles?.username ?? "someone"}</Link>
            {c.caption && <span className="ml-2 text-muted-foreground">{c.caption}</span>}
          </div>
        </Card>
      ))}
    </PageLayout>
  );
}
