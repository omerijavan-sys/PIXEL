import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search, UserCheck, UserMinus, UserPlus, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { tr } from "@/lib/i18n";

type Profile = Pick<Tables<"profiles">, "id" | "username" | "full_name" | "avatar_url">;
type Person = { id: string; profile: Profile | null; mutual: number; since?: string };
type FriendsTab = "requests" | "suggestions" | "friends" | "sent";

const PROFILE_COLUMNS = "id, username, full_name, avatar_url";
const SUGGESTION_LIMIT = 24;
const DISMISSED_KEY = "pixel:dismissed-friend-suggestions";

const readDismissed = (): Set<string> => {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
};

const displayName = (person: Person) => person.profile?.full_name || person.profile?.username || tr("PIXEL user");

const mutualLabel = (count: number) =>
  count > 0 ? (count === 1 ? tr("{count} mutual friend", { count }) : tr("{count} mutual friends", { count })) : null;

const Friends = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [friends, setFriends] = useState<Person[]>([]);
  const [incoming, setIncoming] = useState<Person[]>([]);
  const [outgoing, setOutgoing] = useState<Person[]>([]);
  const [suggestions, setSuggestions] = useState<Person[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(readDismissed);
  const [tab, setTab] = useState<FriendsTab>("requests");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFriends = useCallback(async () => {
    if (!user) return { incomingCount: 0 };
    const [friendRows, incomingRows, outgoingRows, followRows, blockRows] = await Promise.all([
      supabase.from("friendships").select("*").or(`user_low_id.eq.${user.id},user_high_id.eq.${user.id}`),
      supabase.from("friend_requests").select("*").eq("receiver_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      supabase.from("friend_requests").select("*").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      supabase.from("follows").select("follower_id, following_id").or(`follower_id.eq.${user.id},following_id.eq.${user.id}`),
      supabase.from("blocked_users").select("blocked_id").eq("blocker_id", user.id),
    ]);
    for (const result of [friendRows, incomingRows, outgoingRows, followRows, blockRows]) {
      if (result.error) throw result.error;
    }

    const friendList = (friendRows.data ?? []).map((row) => ({
      id: row.user_low_id === user.id ? row.user_high_id : row.user_low_id,
      since: row.created_at,
    }));
    const incomingList = (incomingRows.data ?? []).map((row) => ({ id: row.sender_id, since: row.created_at }));
    const outgoingList = (outgoingRows.data ?? []).map((row) => ({ id: row.receiver_id, since: row.created_at }));

    // People you may know: anyone you follow or who follows you comes first.
    const connected = new Set<string>();
    for (const row of followRows.data ?? []) {
      connected.add(row.follower_id === user.id ? row.following_id : row.follower_id);
    }
    const excluded = new Set<string>([
      user.id,
      ...friendList.map((item) => item.id),
      ...incomingList.map((item) => item.id),
      ...outgoingList.map((item) => item.id),
      ...(blockRows.data ?? []).map((row) => row.blocked_id),
    ]);
    const { data: candidateRows, error: candidateError } = await supabase
      .from("profiles").select(PROFILE_COLUMNS).neq("id", user.id).eq("is_deactivated", false)
      .order("created_at", { ascending: false }).limit(100);
    if (candidateError) throw candidateError;
    const candidates = (candidateRows ?? [])
      .filter((profile) => !excluded.has(profile.id))
      .sort((a, b) => Number(connected.has(b.id)) - Number(connected.has(a.id)))
      .slice(0, SUGGESTION_LIMIT);

    const knownIds = [...new Set([...friendList, ...incomingList, ...outgoingList].map((item) => item.id))];
    const { data: profiles, error: profileError } = knownIds.length
      ? await supabase.from("profiles").select(PROFILE_COLUMNS).in("id", knownIds)
      : { data: [] as Profile[], error: null };
    if (profileError) throw profileError;
    const profileMap = new Map<string, Profile>([...(profiles ?? []), ...candidates].map((profile) => [profile.id, profile]));

    // Mutual friend counts for the people you are deciding about.
    const mutualIds = [...new Set([...incomingList.map((item) => item.id), ...candidates.map((item) => item.id)])];
    const mutualResults = await Promise.all(
      mutualIds.map((id) => supabase.rpc("get_mutual_friend_count", { p_other_user: id })),
    );
    const mutualMap = new Map(mutualIds.map((id, index) => [id, mutualResults[index].data ?? 0]));

    const toPerson = (item: { id: string; since?: string }): Person => ({
      id: item.id,
      since: item.since,
      profile: profileMap.get(item.id) ?? null,
      mutual: mutualMap.get(item.id) ?? 0,
    });
    setFriends(friendList.map(toPerson).sort((a, b) => displayName(a).localeCompare(displayName(b))));
    setIncoming(incomingList.map(toPerson));
    setOutgoing(outgoingList.map(toPerson));
    setSuggestions(
      candidates.map((profile) => toPerson({ id: profile.id }))
        .sort((a, b) => b.mutual - a.mutual),
    );
    return { incomingCount: incomingList.length };
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/auth");
      return;
    }
    let active = true;
    void loadFriends()
      .then(({ incomingCount }) => { if (active && incomingCount === 0) setTab("suggestions"); })
      .catch((error: unknown) => {
        console.error("[friends] Could not load social graph", error);
        if (active) toast.error(tr("Could not load friends."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, user, navigate, loadFriends]);

  const refresh = async () => {
    try {
      await loadFriends();
    } catch (error) {
      console.error("[friends] Could not refresh social graph", error);
      toast.error(tr("Could not refresh friends."));
    }
  };

  const run = async (id: string, action: () => Promise<{ error: { message: string } | null }>, failure: string) => {
    if (busyId) return false;
    setBusyId(id);
    const { error } = await action();
    setBusyId(null);
    if (error) {
      console.error(`[friends] ${failure}`, error);
      toast.error(error.message.includes("unavailable") ? tr("This account is unavailable.") : failure);
      return false;
    }
    return true;
  };

  const respond = async (person: Person, accept: boolean) => {
    const ok = await run(person.id, async () => supabase.rpc("respond_to_friend_request", {
      p_sender_id: person.id, p_accept: accept,
    }), tr("Could not update friend request."));
    if (!ok) return;
    toast.success(accept ? tr("You and {displayName} are now friends.", { displayName: displayName(person) }) : tr("Request deleted."));
    await refresh();
  };

  const addFriend = async (person: Person) => {
    const ok = await run(person.id, async () => {
      const result = await supabase.rpc("send_friend_request", { p_target_id: person.id });
      if (!result.error && result.data === "incoming") toast.info(tr("{displayName} already sent you a request.", { displayName: displayName(person) }));
      return result;
    }, tr("Could not send friend request."));
    if (!ok) return;
    toast.success(tr("Friend request sent."));
    await refresh();
  };

  const cancel = async (person: Person) => {
    const ok = await run(person.id, async () => supabase.rpc("cancel_friend_request", { p_target_id: person.id }),
      tr("Could not cancel friend request."));
    if (ok) await refresh();
  };

  const unfriend = async (person: Person) => {
    if (!window.confirm(tr("Remove {displayName} from your friends?", { displayName: displayName(person) }))) return;
    const ok = await run(person.id, async () => supabase.rpc("remove_friend", { p_target_id: person.id }),
      tr("Could not remove friend."));
    if (!ok) return;
    toast.success(tr("Friend removed."));
    await refresh();
  };

  const dismiss = (person: Person) => {
    setDismissed((current) => {
      const next = new Set(current).add(person.id);
      try {
        window.localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next]));
      } catch {
        // Storage can be unavailable (private mode); the dismissal still lasts for this visit.
      }
      return next;
    });
  };

  const matches = useCallback((person: Person) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return [person.profile?.username, person.profile?.full_name]
      .some((value) => value?.toLowerCase().includes(needle));
  }, [query]);

  const visibleSuggestions = useMemo(
    () => suggestions.filter((person) => !dismissed.has(person.id) && matches(person)),
    [suggestions, dismissed, matches],
  );
  const visibleFriends = useMemo(() => friends.filter(matches), [friends, matches]);
  const visibleIncoming = useMemo(() => incoming.filter(matches), [incoming, matches]);
  const visibleOutgoing = useMemo(() => outgoing.filter(matches), [outgoing, matches]);

  const avatar = (person: Person, className: string) => (
    <Avatar className={className}>
      <AvatarImage src={person.profile?.avatar_url ?? undefined} alt="" className="object-cover" />
      <AvatarFallback className="rounded-none bg-gradient-to-br from-fuchsia-500/40 to-amber-400/30 text-2xl font-semibold">
        {displayName(person)[0]?.toUpperCase() ?? "?"}
      </AvatarFallback>
    </Avatar>
  );

  // One line per person. With two actions, phones put them under the name so it stays readable.
  const row = (person: Person, actions: ReactNode, detail?: string | null, twoActions = false) => (
    <Card key={person.id} className="flex items-center gap-3 p-3">
      <Link to={`/profile/${person.id}`} tabIndex={-1} aria-hidden="true" className="shrink-0">{avatar(person, "h-14 w-14")}</Link>
      <div className={`flex min-w-0 flex-1 gap-2 ${twoActions ? "flex-col sm:flex-row sm:items-center sm:gap-3" : "items-center gap-3"}`}>
        <Link to={`/profile/${person.id}`} className="min-w-0 flex-1">
          <span className="block truncate font-semibold hover:underline">{displayName(person)}</span>
          {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
        </Link>
        <div className={twoActions ? "grid grid-cols-2 gap-2 sm:flex sm:shrink-0" : "flex shrink-0 gap-2"}>{actions}</div>
      </div>
    </Card>
  );
  const about = (person: Person) => mutualLabel(person.mutual) ?? (person.profile?.username ? `\u200e@${person.profile.username}` : null);

  const empty = (icon: ReactNode, title: string, text: string, action?: ReactNode) => (
    <Card className="flex flex-col items-center gap-2 p-8 text-center">
      <span className="text-muted-foreground">{icon}</span>
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
      {action}
    </Card>
  );

  const count = (value: number) => value > 0 && (
    <span className="ms-1.5 rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">{value}</span>
  );

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-3xl space-y-4 px-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">{tr("Friends")}</h1>
            <p className="text-sm text-muted-foreground">
              {friends.length === 1 ? tr("{count} friend", { count: friends.length }) : tr("{count} friends", { count: friends.length })}
              {incoming.length > 0 && (incoming.length === 1 ? tr(" · {count} request", { count: incoming.length }) : tr(" · {count} requests", { count: incoming.length }))}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute start-3 z-10 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Search people")} className="ps-9" aria-label={tr("Search people")} />
          </div>
        </div>

        <Tabs value={tab} onValueChange={(value) => setTab(value as FriendsTab)}>
          <TabsList className="scrollbar-hide flex h-auto w-full justify-start overflow-x-auto">
            <TabsTrigger value="requests" className="flex-1 px-2 text-xs sm:text-sm">{tr("Requests")}{count(incoming.length)}</TabsTrigger>
            <TabsTrigger value="suggestions" className="flex-1 px-2 text-xs sm:text-sm">{tr("Suggestions")}</TabsTrigger>
            <TabsTrigger value="friends" className="flex-1 px-2 text-xs sm:text-sm">{tr("All friends")}</TabsTrigger>
            <TabsTrigger value="sent" className="flex-1 px-2 text-xs sm:text-sm">{tr("Sent##requests")}{count(outgoing.length)}</TabsTrigger>
          </TabsList>

          {loading ? (
            <div className="mt-4 space-y-2">
              {Array.from({ length: 6 }, (_, index) => (
                <Card key={index} className="flex items-center gap-3 p-3"><Skeleton className="h-14 w-14 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div></Card>
              ))}
            </div>
          ) : <>
            <TabsContent value="requests" className="mt-4">
              {visibleIncoming.length ? <div className="space-y-2">
                {visibleIncoming.map((person) => row(person, <>
                  <Button size="sm" disabled={busyId === person.id} onClick={() => void respond(person, true)}>{tr("Confirm")}</Button>
                  <Button size="sm" variant="secondary" disabled={busyId === person.id} onClick={() => void respond(person, false)}>{tr("Delete")}</Button>
                </>, about(person), true))}
              </div> : empty(<UserCheck className="h-8 w-8" />, query ? tr("No matching requests") : tr("No new requests"),
                tr("When people send you friend requests, they'll show up here."),
                <Button size="sm" variant="outline" className="mt-2" onClick={() => setTab("suggestions")}>{tr("See suggestions")}</Button>)}
            </TabsContent>

            <TabsContent value="suggestions" className="mt-4">
              <h2 className="mb-3 font-semibold">{tr("People you may know")}</h2>
              {visibleSuggestions.length ? <div className="space-y-2">
                {visibleSuggestions.map((person) => row(person, <>
                  <Button size="sm" disabled={busyId === person.id} onClick={() => void addFriend(person)}><UserPlus className="me-1.5 h-4 w-4" />{tr("Add friend")}</Button>
                  <Button size="sm" variant="secondary" onClick={() => dismiss(person)}>{tr("Remove")}</Button>
                </>, about(person), true))}
              </div> : empty(<UsersRound className="h-8 w-8" />, tr("No suggestions right now"),
                tr("Follow more people on PIXEL and we'll suggest friends you may know."),
                <Button asChild size="sm" variant="outline" className="mt-2"><Link to="/people">{tr("Discover people")}</Link></Button>)}
            </TabsContent>

            <TabsContent value="friends" className="mt-4 space-y-2">
              {visibleFriends.length ? visibleFriends.map((person) => row(person,
                <Button size="sm" variant="secondary" disabled={busyId === person.id} onClick={() => void unfriend(person)} aria-label={tr("Unfriend {displayName}", { displayName: displayName(person) })}>
                  <UserMinus className="h-4 w-4 sm:me-1.5" /><span className="hidden sm:inline">{tr("Unfriend")}</span>
                </Button>,
                person.profile?.username ? `\u200e@${person.profile.username}` : null,
              )) : empty(<UsersRound className="h-8 w-8" />, query ? tr("No matching friends") : tr("No friends yet"),
                tr("Friends see your friends-only posts and profile details. Following someone doesn't make them a friend."),
                <Button size="sm" variant="outline" className="mt-2" onClick={() => setTab("suggestions")}><UserPlus className="me-2 h-4 w-4" />{tr("Find friends")}</Button>)}
            </TabsContent>

            <TabsContent value="sent" className="mt-4 space-y-2">
              {visibleOutgoing.length ? visibleOutgoing.map((person) => row(person,
                <Button size="sm" variant="secondary" disabled={busyId === person.id} onClick={() => void cancel(person)}>
                  <X className="me-1 h-4 w-4" />{tr("Cancel")}
                </Button>,
                tr("Request sent"),
              )) : empty(<UserPlus className="h-8 w-8" />, tr("No sent requests"), tr("Friend requests you send will wait here until they're answered."))}
            </TabsContent>
          </>}
        </Tabs>
      </main>
      <BottomNav />
    </div>
  );
};

export default Friends;
