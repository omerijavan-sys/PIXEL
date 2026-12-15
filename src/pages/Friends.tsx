import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check, UserMinus, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

type FriendRequest = Tables<"friend_requests">;
type Friendship = Tables<"friendships">;
type Profile = Pick<Tables<"profiles">, "id" | "username" | "full_name" | "avatar_url">;
type RequestWithProfile = FriendRequest & { profile: Profile | null };
type FriendWithProfile = Friendship & { profile: Profile | null; user_id: string };

const Friends = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [friends, setFriends] = useState<FriendWithProfile[]>([]);
  const [incoming, setIncoming] = useState<RequestWithProfile[]>([]);
  const [outgoing, setOutgoing] = useState<RequestWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFriends = useCallback(async () => {
    if (!user) return;
    const [friendRows, incomingRows, outgoingRows] = await Promise.all([
      supabase.from("friendships").select("*").or(`user_low_id.eq.${user.id},user_high_id.eq.${user.id}`),
      supabase.from("friend_requests").select("*").eq("receiver_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      supabase.from("friend_requests").select("*").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
    ]);
    if (friendRows.error) throw friendRows.error;
    if (incomingRows.error) throw incomingRows.error;
    if (outgoingRows.error) throw outgoingRows.error;

    const friendIds = (friendRows.data ?? []).map((row) => row.user_low_id === user.id ? row.user_high_id : row.user_low_id);
    const requestIds = [
      ...(incomingRows.data ?? []).map((row) => row.sender_id),
      ...(outgoingRows.data ?? []).map((row) => row.receiver_id),
    ];
    const profileIds = [...new Set([...friendIds, ...requestIds])];
    const { data: profiles, error: profileError } = profileIds.length
      ? await supabase.from("profiles").select("id, username, full_name, avatar_url").in("id", profileIds)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const profileMap = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    setFriends((friendRows.data ?? []).map((row) => {
      const friendId = row.user_low_id === user.id ? row.user_high_id : row.user_low_id;
      return { ...row, user_id: friendId, profile: profileMap.get(friendId) ?? null };
    }));
    setIncoming((incomingRows.data ?? []).map((row) => ({ ...row, profile: profileMap.get(row.sender_id) ?? null })));
    setOutgoing((outgoingRows.data ?? []).map((row) => ({ ...row, profile: profileMap.get(row.receiver_id) ?? null })));
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/auth");
      return;
    }
    let active = true;
    void loadFriends()
      .catch((error: unknown) => {
        console.error("[friends] Could not load social graph", error);
        if (active) toast.error("Could not load friends.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, user, navigate, loadFriends]);

  const refresh = async () => {
    try {
      await loadFriends();
    } catch (error) {
      console.error("[friends] Could not refresh social graph", error);
      toast.error("Could not refresh friends.");
    }
  };

  const respond = async (request: RequestWithProfile, accept: boolean) => {
    if (busyId) return;
    setBusyId(request.sender_id);
    const { error } = await supabase.rpc("respond_to_friend_request", {
      p_sender_id: request.sender_id,
      p_accept: accept,
    });
    setBusyId(null);
    if (error) {
      console.error("[friends] Could not respond to request", error);
      toast.error("Could not update friend request.");
      return;
    }
    toast.success(accept ? "Friend request accepted." : "Friend request declined.");
    await refresh();
  };

  const cancel = async (request: RequestWithProfile) => {
    setBusyId(request.receiver_id);
    const { error } = await supabase.rpc("cancel_friend_request", { p_target_id: request.receiver_id });
    setBusyId(null);
    if (error) {
      console.error("[friends] Could not cancel request", error);
      toast.error("Could not cancel friend request.");
      return;
    }
    await refresh();
  };

  const remove = async (friend: FriendWithProfile) => {
    const label = friend.profile?.username ?? "this friend";
    if (!window.confirm(`Remove ${label} from your friends?`)) return;
    setBusyId(friend.user_id);
    const { error } = await supabase.rpc("remove_friend", { p_target_id: friend.user_id });
    setBusyId(null);
    if (error) {
      console.error("[friends] Could not remove friendship", error);
      toast.error("Could not remove friend.");
      return;
    }
    toast.success("Friend removed.");
    await refresh();
  };

  const person = (profile: Profile | null, fallbackId: string) => (
    <Link to={`/profile/${fallbackId}`} className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar className="h-10 w-10"><AvatarImage src={profile?.avatar_url ?? undefined} /><AvatarFallback>{profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{profile?.username ?? "PIXEL user"}</span>
        {profile?.full_name && <span className="block truncate text-xs text-muted-foreground">{profile.full_name}</span>}
      </span>
    </Link>
  );

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-2xl space-y-6 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">Friends</h1>
          <p className="text-sm text-muted-foreground">{friends.length} {friends.length === 1 ? "friend" : "friends"}</p>
        </div>
        {loading ? <Card className="p-8 text-center text-muted-foreground">Loading your social graph…</Card> : <>
          <section className="space-y-3">
            <h2 className="font-semibold">Friend requests {incoming.length > 0 && `(${incoming.length})`}</h2>
            {incoming.length ? incoming.map((request) => <Card key={request.id} className="flex items-center gap-3 p-3">
              {person(request.profile, request.sender_id)}
              <Button size="sm" disabled={busyId === request.sender_id} onClick={() => void respond(request, true)} aria-label="Accept friend request"><Check className="h-4 w-4" /></Button>
              <Button size="sm" variant="outline" disabled={busyId === request.sender_id} onClick={() => void respond(request, false)} aria-label="Decline friend request"><X className="h-4 w-4" /></Button>
            </Card>) : <Card className="p-4 text-sm text-muted-foreground">No pending friend requests.</Card>}
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold">Sent requests {outgoing.length > 0 && `(${outgoing.length})`}</h2>
            {outgoing.length ? outgoing.map((request) => <Card key={request.id} className="flex items-center gap-3 p-3">
              {person(request.profile, request.receiver_id)}
              <Button size="sm" variant="outline" disabled={busyId === request.receiver_id} onClick={() => void cancel(request)}><X className="mr-1 h-4 w-4" />Cancel</Button>
            </Card>) : <Card className="p-4 text-sm text-muted-foreground">No sent requests.</Card>}
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold">All friends</h2>
            {friends.length ? friends.map((friend) => <Card key={friend.user_id} className="flex items-center gap-3 p-3">
              {person(friend.profile, friend.user_id)}
              <Button size="sm" variant="outline" disabled={busyId === friend.user_id} onClick={() => void remove(friend)} aria-label="Remove friend"><UserMinus className="h-4 w-4" /></Button>
            </Card>) : <Card className="space-y-3 p-5 text-center">
              <p className="text-sm text-muted-foreground">You haven’t added any friends yet. Following someone does not automatically make them a friend.</p>
              <Button asChild size="sm" variant="outline"><Link to="/people"><UserPlus className="mr-2 h-4 w-4" />Discover people</Link></Button>
            </Card>}
          </section>
        </>}
      </main>
      <BottomNav />
    </div>
  );
};

export default Friends;
