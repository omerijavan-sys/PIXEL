import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PixelBadge } from "@/components/PixelBadge";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/db";
import { toast } from "sonner";
import { tr } from "@/lib/i18n";

type Person = { id: string; username: string; avatar_url: string | null; full_name: string | null };
type Tab = "followers" | "following";

export function FollowListDialog({ profileId, tab, onClose }: { profileId: string; tab: Tab | null; onClose: () => void }) {
  const { user } = useAuth();
  const [active, setActive] = useState<Tab>("followers");
  const [lists, setLists] = useState<Record<Tab, Person[] | null>>({ followers: null, following: null });
  const [iFollow, setIFollow] = useState<Set<string>>(new Set());
  const [followsMe, setFollowsMe] = useState<Set<string>>(new Set());

  useEffect(() => { if (tab) setActive(tab); }, [tab]);

  useEffect(() => {
    if (!tab) return;
    let cancelled = false;
    void (async () => {
      const [{ data: a }, { data: b }] = await Promise.all([
        db.from("follows").select("follower_id").eq("following_id", profileId).limit(300),
        db.from("follows").select("following_id").eq("follower_id", profileId).limit(300),
      ]);
      const followerIds: string[] = (a ?? []).map((r: { follower_id: string }) => r.follower_id);
      const followingIds: string[] = (b ?? []).map((r: { following_id: string }) => r.following_id);
      const all = [...new Set([...followerIds, ...followingIds])];
      const { data: people } = all.length ? await db.from("profiles").select("id, username, avatar_url, full_name").in("id", all) : { data: [] };
      const byId = new Map<string, Person>((people ?? []).map((p: Person) => [p.id, p]));
      if (user) {
        const [{ data: mine }, { data: theirs }] = await Promise.all([
          db.from("follows").select("following_id").eq("follower_id", user.id).in("following_id", all.length ? all : ["00000000-0000-0000-0000-000000000000"]),
          db.from("follows").select("follower_id").eq("following_id", user.id).in("follower_id", all.length ? all : ["00000000-0000-0000-0000-000000000000"]),
        ]);
        if (!cancelled) {
          setIFollow(new Set((mine ?? []).map((r: { following_id: string }) => r.following_id)));
          setFollowsMe(new Set((theirs ?? []).map((r: { follower_id: string }) => r.follower_id)));
        }
      }
      if (!cancelled) setLists({
        followers: followerIds.map((id) => byId.get(id)).filter(Boolean) as Person[],
        following: followingIds.map((id) => byId.get(id)).filter(Boolean) as Person[],
      });
    })();
    return () => { cancelled = true; };
  }, [tab, profileId, user]);

  const toggle = async (id: string) => {
    if (!user) return;
    try {
      if (iFollow.has(id)) {
        const { error } = await db.from("follows").delete().eq("follower_id", user.id).eq("following_id", id);
        if (error) throw error;
        setIFollow((s) => { const n = new Set(s); n.delete(id); return n; });
      } else {
        const { data, error } = await db.rpc("request_to_follow", { p_target_id: id });
        if (error) throw error;
        if (data === "requested") toast.success(tr("Follow request sent"));
        else setIFollow((s) => new Set(s).add(id));
      }
    } catch { toast.error(tr("Could not update follow.")); }
  };

  const list = lists[active];
  return (
    <Dialog open={tab !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{tr("Connections")}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 rounded-lg bg-muted p-1 text-sm font-semibold">
          {(["followers", "following"] as Tab[]).map((t) => (
            <button key={t} onClick={() => setActive(t)} className={`rounded-md py-1.5 capitalize ${active === t ? "bg-background shadow" : "text-muted-foreground"}`}>
              {t} {lists[t] ? lists[t]!.length : ""}
            </button>
          ))}
        </div>
        <div className="max-h-[55vh] space-y-1 overflow-y-auto">
          {!list && <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin" />}
          {list?.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-lg p-2">
              <Link to={`/profile/${p.id}`} onClick={onClose} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar className="h-11 w-11"><AvatarImage src={p.avatar_url ?? undefined} /><AvatarFallback>{p.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                <div className="min-w-0">
                  <p className="flex items-center gap-1 truncate text-sm font-semibold">{p.username}<PixelBadge userId={p.id} className="h-4 w-4" /></p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.full_name ? `${p.full_name} · ` : ""}{p.id === user?.id ? tr("You") : followsMe.has(p.id) ? tr("Follows you") : iFollow.has(p.id) ? tr("You follow") : ""}
                  </p>
                </div>
              </Link>
              {user && p.id !== user.id && (
                <Button size="sm" variant={iFollow.has(p.id) ? "outline" : "default"} onClick={() => void toggle(p.id)}>
                  {iFollow.has(p.id) ? tr("Following") : followsMe.has(p.id) ? tr("Follow back") : tr("Follow")}
                </Button>
              )}
            </div>
          ))}
          {list && !list.length && <p className="py-8 text-center text-sm text-muted-foreground">{tr("Nobody here yet.")}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
