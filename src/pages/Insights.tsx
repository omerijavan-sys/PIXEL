import { IS_PLAY } from "@/lib/play";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useMyLevel } from "@/hooks/useMyLevel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { tr } from "@/lib/i18n";

type Stats = { posts: number; reels: number; reel_views: number; post_likes: number; reel_likes: number; comments: number; followers: number; followers_30d: number; following: number };

const Insights = () => {
  const { user } = useAuth();
  const { level, loading } = useMyLevel();
  const navigate = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (!user || level < 2) return;
    void supabase.rpc("my_insights" as never).then(({ data }) => setStats((data as unknown as Stats) ?? null));
  }, [user?.id, level]);

  const tiles: [string, number | undefined][] = stats ? [
    [tr("Followers"), stats.followers], [tr("New followers (30 days)"), stats.followers_30d], [tr("Following##count"), stats.following],
    [tr("Posts"), stats.posts], [tr("Reels"), stats.reels], [tr("Reel views"), stats.reel_views],
    [tr("Likes on posts"), stats.post_likes], [tr("Likes on reels"), stats.reel_likes], [tr("Comments received"), stats.comments],
  ] : [];

  return (
    <div className="min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><BarChart3 className="h-6 w-6" /> {tr("Insights")}</h1>
        {!loading && level < 2 ? (
          <Card className="space-y-2 p-4">
            <p className="font-semibold">{tr("Insights come with Nova")}</p>
            <p className="text-sm text-muted-foreground">{tr("See your followers, likes, comments and reel views at a glance.")}</p>
            {!IS_PLAY && <Button onClick={() => navigate("/premium")}>{tr("See plans")}</Button>}
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {tiles.map(([label, value]) => (
              <Card key={label} className="p-4">
                <p className="text-2xl font-bold">{Number(value ?? 0).toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </Card>
            ))}
          </div>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default Insights;
