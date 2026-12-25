import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2, UserPlus, Check, Search } from "lucide-react";
import { toast } from "sonner";
import { tr, trText } from "@/lib/i18n";

const People = () => {
  const { user } = useAuth();
  const [people, setPeople] = useState<any[]>([]);
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        let profilesQuery = supabase
          .from("profiles")
          .select("id, username, avatar_url, full_name, bio, is_private")
          .eq("is_deactivated", false);
        if (user) profilesQuery = profilesQuery.neq("id", user.id);
        const { data: profiles } = await profilesQuery.limit(50);
        setPeople(profiles || []);

        if (user) {
          const { data: follows } = await supabase
            .from("follows")
            .select("following_id")
            .eq("follower_id", user.id);
          setFollowing(new Set((follows || []).map((f: any) => f.following_id)));
          const { data: requests, error: requestsError } = await supabase
            .from("follow_requests")
            .select("target_id")
            .eq("requester_id", user.id);
          if (requestsError) throw requestsError;
          setRequested(new Set((requests || []).map((request) => request.target_id)));
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user]);

  const toggleFollow = async (id: string) => {
    if (!user) return toast.error(tr("Sign in to follow"));
    const isFollowing = following.has(id);
    const isRequested = requested.has(id);
    if (isFollowing || isRequested) {
      const { error } = isFollowing
        ? await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", id)
        : await supabase.from("follow_requests").delete().eq("requester_id", user.id).eq("target_id", id);
      if (error) return toast.error(tr("Could not update follow status."));
      if (isFollowing) setFollowing((current) => new Set([...current].filter((target) => target !== id)));
      else setRequested((current) => new Set([...current].filter((target) => target !== id)));
      return;
    }
    const { data, error } = await supabase.rpc("request_to_follow", { p_target_id: id });
    if (error) return toast.error(trText(error.message));
    if (data === "requested") setRequested((current) => new Set(current).add(id));
    else setFollowing((current) => new Set(current).add(id));
  };

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <h1 className="text-2xl font-bold mb-1">{tr("People to follow")}</h1>
        <p className="text-sm text-muted-foreground mb-4">{tr("Discover new creators on PIXEL")}</p>

        <div className="relative mb-6">
          <Search className="absolute start-4 z-10 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={tr("Search people by name or username...")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="ps-11 h-12 rounded-full liquid-glass border-none"
          />
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : people.filter((p) => {
            const q = query.trim().toLowerCase();
            if (!q) return true;
            return (
              p.username?.toLowerCase().includes(q) ||
              p.full_name?.toLowerCase().includes(q)
            );
          }).length === 0 ? (
          <p className="text-center text-muted-foreground py-12">{tr("No matching people")}</p>
        ) : (
          <div className="space-y-3">
            {people
              .filter((p) => {
                const q = query.trim().toLowerCase();
                if (!q) return true;
                return (
                  p.username?.toLowerCase().includes(q) ||
                  p.full_name?.toLowerCase().includes(q)
                );
              })
              .map((p) => {
              const isFollowing = following.has(p.id);
              const isRequested = requested.has(p.id);
              return (
                <Card key={p.id} className="p-3 flex items-center gap-3">
                  <Link to={`/profile/${p.id}`} className="flex items-center gap-3 flex-1 min-w-0">
                    <Avatar className="h-12 w-12">
                      <AvatarImage src={p.avatar_url || undefined} />
                      <AvatarFallback>{p.username?.[0]?.toUpperCase() || "?"}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{p.username}</p>
                      {p.full_name && <p className="text-xs text-muted-foreground truncate">{p.full_name}</p>}
                      {p.bio && <p className="text-xs text-muted-foreground truncate">{p.bio}</p>}
                    </div>
                  </Link>
                  <Button
                    size="sm"
                    variant={isFollowing || isRequested ? "outline" : "default"}
                    onClick={() => toggleFollow(p.id)}
                    className={!isFollowing && !isRequested ? "bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))]" : ""}
                  >
                    {isFollowing ? <><Check className="h-4 w-4 me-1" /> {tr("Following")}</> : isRequested ? tr("Requested") : <><UserPlus className="h-4 w-4 me-1" /> {tr("Follow")}</>}
                  </Button>
                </Card>
              );
            })}
          </div>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default People;
