import { IS_LITE } from "@/lib/lite";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { AuraCard } from "@/components/AuraCard";
import { PlanReminder } from "@/components/PlanReminder";
import { PushNudge } from "@/components/PushNudge";
import { useState, useEffect, useCallback, useRef, memo, ComponentProps } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Bot, Grid2X2, HelpCircle, Home as HomeIcon, MessageCircle, Plus, Radio,
  Search, Settings, Sparkles, UserRound, UsersRound, Bell, Users,
} from "lucide-react";
import { PrimeAI } from "@/components/PrimeAI";
import { PostCard } from "@/components/PostCard";
import { StoriesExperience } from "@/components/StoriesExperience";
import { BottomNav } from "@/components/BottomNav";
import { normalizePosts, queryFeed } from "@/lib/posts";
import { db } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";
import { toast } from "sonner";
import type { Tables } from "@/integrations/supabase/types";
import { tr } from "@/lib/i18n";

const MemoizedPostCard = memo(PostCard);
type Tab = "everyone" | "friends" | "following";
const TABS: { key: Tab; label: string; empty: string }[] = [
  { key: "everyone", label: tr("Everyone"), empty: tr("No posts yet. Start following people or create your first post!") },
  { key: "friends", label: tr("Friends"), empty: tr("Posts from your friends show here.") },
  { key: "following", label: tr("Following"), empty: tr("Posts from people you follow show here.") },
];
/** Whose posts a tab shows; the most recently added first, as many as fit in one request. */
const MAX_PEOPLE = 300;
async function peopleOf(tab: Tab, userId: string): Promise<string[] | null> {
  if (tab === "everyone") return null;
  const { data, error } = tab === "friends"
    ? await db.from("friendships").select("user_low_id, user_high_id").or(`user_low_id.eq.${userId},user_high_id.eq.${userId}`).order("created_at", { ascending: false }).limit(MAX_PEOPLE)
    : await db.from("follows").select("following_id").eq("follower_id", userId).order("created_at", { ascending: false }).limit(MAX_PEOPLE);
  if (error) throw error;
  return ((data ?? []) as Record<string, string>[]).map((row) => tab === "following" ? row.following_id : row.user_low_id === userId ? row.user_high_id : row.user_low_id);
}
type Creator = Pick<Tables<"profiles">, "id" | "username" | "avatar_url"> & {
  followerCount: number;
  following: boolean;
  requested: boolean;
};

const Home = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [posts, setPosts] = useState<ComponentProps<typeof PostCard>["post"][]>([]);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [loading, setLoading] = useState(true);
  const isGuest = sessionStorage.getItem("guest_mode") === "true";

  useEffect(() => {
    if (!authLoading && !user && !isGuest) navigate("/auth");
  }, [user, authLoading, navigate, isGuest]);

  const PAGE = IS_LITE ? 12 : 30; // Lite loads the feed in smaller steps
  const loadedRef = useRef<{ count: number; oldest: string | null }>({ count: 0, oldest: null });
  const [tab, setTab] = useState<Tab>("everyone");
  const tabRef = useRef(tab);
  const [switching, setSwitching] = useState(false);
  const [failed, setFailed] = useState(false);
  const userId = user?.id;
  const [more, setMore] = useState<"yes" | "loading" | "failed" | "no">("no");
  const endRef = useRef<HTMLDivElement>(null);

  /** Refreshes everything already on screen, or adds the next page of older posts. */
  const loadPosts = useCallback(async (older: boolean) => {
    const { count, oldest } = loadedRef.current;
    const forTab = tabRef.current;
    const size = older ? PAGE : Math.max(PAGE, count);
    if (older) setMore("loading");
    try {
      const people = userId ? await peopleOf(forTab, userId) : null;
      let query = queryFeed()
        .order("created_at", { ascending: false })
        .limit(size);
      if (people) query = query.in("user_id", people);
      if (older && oldest) query = query.lte("created_at", oldest);
      const { data, error } = people?.length === 0 ? { data: [], error: null } : await query;
      if (error) throw error;
      if (tabRef.current !== forTab) return; // they moved to another tab meanwhile
      setFailed(false);
      const rows = (data ?? []) as unknown as { created_at: string }[];
      const next = normalizePosts(rows);
      loadedRef.current = { count: older ? count + rows.length : rows.length, oldest: rows[rows.length - 1]?.created_at ?? oldest };
      setPosts((current) => older ? [...current, ...next.filter((post) => !current.some((shown) => shown.id === post.id))] : next);
      setMore(rows.length === size ? "yes" : "no");
    } catch (error) {
      console.error("Error fetching posts:", error);
      if (tabRef.current !== forTab) return;
      if (older) setMore("failed");
      else setFailed(true);
    } finally {
      setLoading(false);
      if (tabRef.current === forTab) setSwitching(false);
    }
  }, [PAGE, userId]);
  const openTab = (next: Tab) => {
    if (next === tab) return;
    tabRef.current = next;
    loadedRef.current = { count: 0, oldest: null };
    setTab(next);
    setPosts([]);
    setMore("no");
    setFailed(false);
    setSwitching(true);
    void loadPosts(false);
  };
  const fetchPosts = useCallback(() => loadPosts(false), [loadPosts]);

  // Older posts load just before you reach the end.
  useEffect(() => {
    const end = endRef.current;
    if (more !== "yes" || !end) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { observer.disconnect(); void loadPosts(true); } }, { rootMargin: "800px" });
    observer.observe(end);
    return () => observer.disconnect();
  }, [more, loading, authLoading, loadPosts]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  const fetchCreators = useCallback(async () => {
    const profilesQuery = supabase.from("profiles")
      .select("id, username, avatar_url")
      .eq("is_deactivated", false)
      .order("created_at", { ascending: false })
      .limit(20);
    const { data: profiles, error } = user
      ? await profilesQuery.neq("id", user.id)
      : await profilesQuery;
    if (error) {
      console.error("[home] Could not load trending creators", error);
      return;
    }
    if (!profiles?.length) {
      setCreators([]);
      return;
    }

    const creatorIds = profiles.map((profile) => profile.id);
    const [{ data: follows, error: followsError }, { data: mine, error: mineError }, { data: requests, error: requestsError }] = await Promise.all([
      supabase.from("follows").select("following_id").in("following_id", creatorIds).limit(1000),
      user ? supabase.from("follows").select("following_id").eq("follower_id", user.id).in("following_id", creatorIds) : Promise.resolve({ data: [], error: null }),
      user ? supabase.from("follow_requests").select("target_id").eq("requester_id", user.id).in("target_id", creatorIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (followsError || mineError || requestsError) {
      console.error("[home] Could not load creator recommendations", followsError || mineError || requestsError);
      return;
    }
    const counts = new Map<string, number>();
    for (const follow of follows ?? []) counts.set(follow.following_id, (counts.get(follow.following_id) ?? 0) + 1);
    const followedIds = new Set((mine ?? []).map((follow) => follow.following_id));
    const requestedIds = new Set((requests ?? []).map((request) => request.target_id));
    setCreators(profiles.map((profile) => ({
      ...profile,
      followerCount: counts.get(profile.id) ?? 0,
      following: followedIds.has(profile.id),
      requested: requestedIds.has(profile.id),
    })).sort((a, b) => b.followerCount - a.followerCount).slice(0, 5));
  }, [user]);

  useEffect(() => {
    void fetchCreators();
  }, [fetchCreators]);

  const followCreator = async (creator: Creator) => {
    if (!user || isGuest) {
      toast.info(tr("Sign in to follow creators."));
      return;
    }
    try {
      if (creator.following) {
        const { error } = await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", creator.id);
        if (error) throw error;
        setCreators((current) => current.map((item) => item.id === creator.id ? { ...item, following: false } : item));
        return;
      }
      if (creator.requested) {
        const { error } = await supabase.from("follow_requests").delete().eq("requester_id", user.id).eq("target_id", creator.id);
        if (error) throw error;
        setCreators((current) => current.map((item) => item.id === creator.id ? { ...item, requested: false } : item));
        return;
      }
      const { data, error } = await supabase.rpc("request_to_follow", { p_target_id: creator.id });
      if (error) throw error;
      setCreators((current) => current.map((item) => item.id === creator.id
        ? { ...item, following: data !== "requested", requested: data === "requested" }
        : item));
    } catch (error) {
      console.error("[home] Could not update creator follow", error);
      toast.error(tr("Could not update follow status."));
    }
  };

  const openAi = (prompt?: string) => {
    window.dispatchEvent(new CustomEvent("pixel:open-ai", { detail: { prompt } }));
  };

  const profilePath = user ? `/profile/${user.id}` : "/auth";
  const desktopItems = [
    { to: "/home", label: tr("Home"), icon: HomeIcon },
    { to: "/explore", label: tr("Explore"), icon: Search },
    { to: "/messages", label: tr("Messages"), icon: MessageCircle },
    { to: "/notifications", label: tr("Notifications"), icon: Bell },
    { to: "/create", label: tr("Create"), icon: Plus },
    { to: "/live", label: tr("Live"), icon: Radio },
    { to: "/saved", label: tr("Grid"), icon: Grid2X2 },
    { to: profilePath, label: tr("Profile"), icon: UserRound },
  ];

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050505] text-white">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user && !isGuest) return null;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#050505] pb-20 text-white lg:pb-0">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-0 bg-[radial-gradient(ellipse_at_18%_20%,hsl(var(--primary)/0.14),transparent_38%),radial-gradient(ellipse_at_78%_48%,hsl(var(--accent)/0.08),transparent_42%),linear-gradient(135deg,hsl(var(--primary)/0.07),rgba(5,5,5,0.96)_65%)]" />

      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-white/10 bg-[#050505]/80 px-4 backdrop-blur-xl lg:hidden">
        <Logo className="[&_img]:h-7 [&_img]:w-7 [&_span]:text-xl" />
        <nav className="flex items-center gap-1" aria-label={tr("Mobile header")}>
          <Link to="/explore" aria-label={tr("Search")} className="rounded-full p-2 text-zinc-300 hover:bg-white/10 hover:text-white"><Search className="h-5 w-5" /></Link>
          <Link to="/notifications" aria-label={tr("Notifications")} className="rounded-full p-2 text-zinc-300 hover:bg-white/10 hover:text-white"><Bell className="h-5 w-5" /></Link>
          <Link to="/messages" aria-label={tr("Messages")} className="rounded-full p-2 text-zinc-300 hover:bg-white/10 hover:text-white"><MessageCircle className="h-5 w-5" /></Link>
        </nav>
      </header>

      <div className="relative z-10 min-h-screen lg:grid lg:grid-cols-[260px_minmax(0,1fr)_320px]">
        <aside className="sticky top-0 hidden h-screen flex-col border-r border-white/10 px-3 py-6 lg:flex">
          <Link to="/home" className="mb-8 px-3" aria-label={tr("PIXEL Home")}><Logo /></Link>
          <nav className="flex flex-col gap-1" aria-label={tr("Main navigation")}>
            {desktopItems.map(({ to, label, icon: Icon }) => {
              const active = location.pathname === to || (to.startsWith("/profile/") && location.pathname.startsWith("/profile/"));
              return (
                <Link
                  key={label}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-12 items-center gap-4 rounded-xl px-3 text-sm transition-colors ${
                    active ? "bg-white/10 text-white shadow-[0_0_24px_rgba(217,70,239,0.13)]" : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <Icon className="h-5 w-5" /> {label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col gap-1">
            <Link to="/settings" className="flex h-12 items-center gap-4 rounded-xl px-3 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><Settings className="h-5 w-5" /> {tr("Settings")}</Link>
            <Link to="/about" className="flex h-12 items-center gap-4 rounded-xl px-3 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><HelpCircle className="h-5 w-5" /> {tr("Help")}</Link>
          </div>
        </aside>

        <main className="min-w-0">
          <div className="mx-auto w-full max-w-[640px] px-3 py-4 sm:px-4 lg:py-6">
            <StoriesExperience />
            <AnnouncementBanner />
            <PlanReminder />
            {user && <PushNudge />}
            <AuraCard />
            {user && (
              <div role="tablist" aria-label={tr("Whose posts to show")} className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 lg:mt-6">
                {TABS.map(({ key, label }) => (
                  <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => openTab(key)}
                    className={`truncate rounded-lg px-2 py-2 text-sm transition-colors ${tab === key ? "bg-white/10 font-semibold text-white" : "text-zinc-400 hover:text-white"}`}>{label}</button>
                ))}
              </div>
            )}
            <div className="mt-4 space-y-4">
              {switching ? <Loader2 className="mx-auto my-12 h-7 w-7 animate-spin text-primary" aria-label={tr("Loading")} /> : posts.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-12 text-center text-zinc-400 backdrop-blur-xl">
                  {failed
                    ? <>{tr("Couldn't load posts.")} <button type="button" className="underline" onClick={() => void fetchPosts()}>{tr("Try again")}</button></>
                    : <>{TABS.find((one) => one.key === tab)?.empty}{tab !== "everyone" && <Link to="/people" className="mt-3 block text-sm font-medium text-fuchsia-300 hover:underline">{tr("Find people")}</Link>}</>}
                </div>
              ) : (
                posts.map((post) => (
                  <MemoizedPostCard key={post.id} post={post} onLikeChange={fetchPosts} isGuest={isGuest} />
                ))
              )}
              <div ref={endRef} className="flex min-h-px justify-center text-sm text-zinc-400">
                {more === "loading" && <Loader2 className="my-4 h-6 w-6 animate-spin text-primary" aria-label={tr("Loading more posts")} />}
                {more === "failed" && <Button variant="outline" className="my-4" onClick={() => void loadPosts(true)}>{tr("Couldn't load more. Try again")}</Button>}
                {more === "no" && posts.length > PAGE && <p className="py-6">{tr("You're all caught up.")}</p>}
              </div>
            </div>
          </div>
        </main>

        <aside className="sticky top-0 hidden h-screen flex-col gap-5 py-6 pr-6 pl-2 lg:flex">
          <nav className="flex items-center justify-end gap-2" aria-label={tr("Utility navigation")}>
            <Link to="/friends" aria-label={tr("Friend requests")} className="rounded-full p-2 text-zinc-400 hover:bg-white/10 hover:text-white"><UsersRound className="h-5 w-5" /></Link>
            <Link to="/messages" aria-label={tr("Messages")} className="rounded-full p-2 text-zinc-400 hover:bg-white/10 hover:text-white"><MessageCircle className="h-5 w-5" /></Link>
            <Link to="/settings" aria-label={tr("Settings")} className="rounded-full p-2 text-zinc-400 hover:bg-white/10 hover:text-white"><Settings className="h-5 w-5" /></Link>
          </nav>

          <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.6)] backdrop-blur-xl">
            <h2 className="mb-3 text-sm font-semibold">{tr("Quick Actions")}</h2>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" className="h-20 flex-col gap-2 border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-fuchsia-500/10 hover:text-white" onClick={() => openAi(tr("Help me use PIXEL and discover what I can do."))}>
                <Sparkles className="h-5 w-5 text-fuchsia-300" /><span className="text-xs">{tr("AI Assistant")}</span>
              </Button>
              <Button variant="outline" className="h-20 flex-col gap-2 border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-fuchsia-500/10 hover:text-white" onClick={() => openAi(tr("Act as my PIXEL bot. Help me with my account and social activity."))}>
                <Bot className="h-5 w-5 text-amber-300" /><span className="text-xs">{tr("PIXEL Bot")}</span>
              </Button>
            </div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.6)] backdrop-blur-xl">
            <h2 className="mb-4 text-sm font-semibold">{tr("Trending Creators")}</h2>
            <div className="space-y-4">
              {creators.map((creator) => (
                <div key={creator.id} className="flex min-w-0 items-center gap-3">
                  <Link to={`/profile/${creator.id}`} className="shrink-0 rounded-full bg-gradient-to-br from-fuchsia-500 via-rose-400 to-amber-300 p-[2px]">
                    <Avatar className="h-9 w-9 border-2 border-[#09090b]">
                      <AvatarImage src={creator.avatar_url ?? undefined} alt="" />
                      <AvatarFallback>{creator.username[0]?.toUpperCase() ?? "?"}</AvatarFallback>
                    </Avatar>
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link to={`/profile/${creator.id}`} className="block truncate text-sm font-medium hover:text-fuchsia-200">{creator.username}</Link>
                    <span className="text-xs text-zinc-400">{tr("{followerCount} followers", { followerCount: creator.followerCount.toLocaleString() })}</span>
                  </div>
                  {user && user.id !== creator.id && (
                    <button onClick={() => void followCreator(creator)} className="shrink-0 text-xs font-medium text-fuchsia-300 hover:text-fuchsia-200">
                      {creator.following ? tr("Following") : creator.requested ? tr("Requested") : tr("Follow")}
                    </button>
                  )}
                </div>
              ))}
              {creators.length === 0 && <p className="text-sm text-zinc-400">{tr("Creator profiles will appear here.")}</p>}
            </div>
          </section>

          <div className="mt-auto flex items-center gap-2 px-1 text-xs text-zinc-500"><Users className="h-4 w-4" /> {tr("Build your community on PIXEL")}</div>
        </aside>
      </div>

      <BottomNav />
      <PrimeAI showLauncher={false} />
    </div>
  );
};

export default Home;
