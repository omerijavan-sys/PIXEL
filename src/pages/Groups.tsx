import { openedForNew } from "@/lib/open-on-arrival";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import {
  ArrowLeft, Globe, LockKeyhole, MoreHorizontal, Newspaper, Plus, Search, Shield, Trash2, Users, UsersRound,
} from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { tr, trText } from "@/lib/i18n";

type CommunityGroup = Tables<"community_groups">;
type GroupMember = Tables<"community_group_members">;
type GroupPost = Tables<"community_group_posts">;
type Profile = Pick<Tables<"profiles">, "id" | "username" | "full_name" | "avatar_url">;
type PostWithAuthor = GroupPost & { author: Profile | null; groupName?: string };
type MemberWithProfile = GroupMember & { profile: Profile | null };
type ListTab = "feed" | "yours" | "discover";

const PROFILE_COLUMNS = "id, username, full_name, avatar_url";

// Each group gets a stable cover colour from its id, so covers differ without uploads.
const COVERS = [
  "from-fuchsia-600 via-rose-500 to-amber-400",
  "from-sky-600 via-indigo-500 to-fuchsia-500",
  "from-emerald-600 via-teal-500 to-sky-500",
  "from-amber-500 via-orange-500 to-rose-600",
  "from-violet-700 via-purple-500 to-pink-500",
  "from-cyan-600 via-blue-600 to-violet-600",
];
const coverFor = (id: string) => {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return COVERS[Math.abs(hash) % COVERS.length];
};

const nameOf = (profile: Profile | null) => profile?.full_name || profile?.username || tr("PIXEL member");
const ago = (value: string) => formatDistanceToNow(new Date(value), { addSuffix: true });

const loadProfiles = async (ids: string[]) => {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, Profile>();
  const { data, error } = await supabase.from("profiles").select(PROFILE_COLUMNS).in("id", unique);
  if (error) throw error;
  return new Map((data ?? []).map((profile) => [profile.id, profile]));
};

const PersonAvatar = ({ profile, className = "h-10 w-10" }: { profile: Profile | null; className?: string }) => (
  <Avatar className={className}>
    <AvatarImage src={profile?.avatar_url ?? undefined} alt="" className="object-cover" />
    <AvatarFallback>{nameOf(profile)[0]?.toUpperCase() ?? "?"}</AvatarFallback>
  </Avatar>
);

const GroupBadge = ({ group, className = "h-12 w-12 text-lg" }: { group: CommunityGroup; className?: string }) => (
  <span className={`flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br font-bold text-white ${coverFor(group.id)} ${className}`}>
    {group.name[0]?.toUpperCase()}
  </span>
);

const PrivacyLabel = ({ privacy }: { privacy: string }) => (
  <span className="inline-flex items-center gap-1">
    {privacy === "private" ? <LockKeyhole className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
    {privacy === "private" ? tr("Private group") : tr("Public group")}
  </span>
);

const Groups = () => {
  const { groupId } = useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [me, setMe] = useState<Profile | null>(null);
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [memberships, setMemberships] = useState<GroupMember[]>([]);
  const [feed, setFeed] = useState<PostWithAuthor[]>([]);
  const [group, setGroup] = useState<CommunityGroup | null>(null);
  const [membership, setMembership] = useState<GroupMember | null>(null);
  const [posts, setPosts] = useState<PostWithAuthor[]>([]);
  const [requests, setRequests] = useState<MemberWithProfile[]>([]);
  const [groupMembers, setGroupMembers] = useState<MemberWithProfile[]>([]);
  const [listTab, setListTab] = useState<ListTab>("feed");
  const [groupTab, setGroupTab] = useState("discussion");
  const [query, setQuery] = useState("");
  const [postText, setPostText] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState<"public" | "private">("public");
  const [createOpen, setCreateOpen] = useState(openedForNew);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const membershipByGroup = useMemo(
    () => new Map(memberships.map((item) => [item.group_id, item])),
    [memberships],
  );
  const isAdmin = membership?.status === "active" && (membership.role === "owner" || membership.role === "moderator");

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    void supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).maybeSingle()
      .then(({ data }) => setMe(data ?? null));
  }, [user]);

  const loadGroups = useCallback(async () => {
    if (!user) return;
    const [{ data: groupRows, error: groupError }, { data: memberRows, error: memberError }] = await Promise.all([
      supabase.from("community_groups").select("*").order("created_at", { ascending: false }),
      supabase.from("community_group_members").select("*").eq("user_id", user.id),
    ]);
    if (groupError) throw groupError;
    if (memberError) throw memberError;
    setGroups(groupRows ?? []);
    setMemberships(memberRows ?? []);

    // Feed: recent posts from every group you are an active member of.
    const activeIds = (memberRows ?? []).filter((row) => row.status === "active").map((row) => row.group_id);
    if (!activeIds.length) {
      setFeed([]);
      return;
    }
    const { data: postRows, error: postError } = await supabase
      .from("community_group_posts").select("*").in("group_id", activeIds)
      .order("created_at", { ascending: false }).limit(30);
    if (postError) throw postError;
    const authors = await loadProfiles((postRows ?? []).map((post) => post.user_id));
    const groupNames = new Map((groupRows ?? []).map((row) => [row.id, row.name]));
    setFeed((postRows ?? []).map((post) => ({
      ...post, author: authors.get(post.user_id) ?? null, groupName: groupNames.get(post.group_id),
    })));
  }, [user]);

  const loadGroup = useCallback(async () => {
    if (!user || !groupId) {
      setGroup(null);
      setMembership(null);
      setPosts([]);
      setRequests([]);
      setGroupMembers([]);
      return;
    }

    const { data: groupRow, error: groupError } = await supabase
      .from("community_groups").select("*").eq("id", groupId).maybeSingle();
    if (groupError) throw groupError;
    setGroup(groupRow);
    if (!groupRow) return;

    // Members see only their own row; owners and moderators see everyone.
    const { data: memberRows, error: memberError } = await supabase
      .from("community_group_members").select("*").eq("group_id", groupId);
    if (memberError) throw memberError;
    const ownMembership = memberRows?.find((row) => row.user_id === user.id) ?? null;
    setMembership(ownMembership);
    const admin = ownMembership?.status === "active" && ["owner", "moderator"].includes(ownMembership.role);

    let postRows: GroupPost[] = [];
    if (ownMembership?.status === "active") {
      const { data, error: postError } = await supabase
        .from("community_group_posts").select("*").eq("group_id", groupId)
        .order("created_at", { ascending: false }).limit(50);
      if (postError) throw postError;
      postRows = data ?? [];
    }
    const listed = admin ? (memberRows ?? []).filter((row) => row.status !== "declined") : [];
    const profiles = await loadProfiles([...postRows.map((post) => post.user_id), ...listed.map((row) => row.user_id)]);

    setPosts(postRows.map((post) => ({ ...post, author: profiles.get(post.user_id) ?? null })));
    const withProfile = (row: GroupMember) => ({ ...row, profile: profiles.get(row.user_id) ?? null });
    setRequests(listed.filter((row) => row.status === "pending").map(withProfile));
    const roleOrder: Record<string, number> = { owner: 0, moderator: 1, member: 2 };
    setGroupMembers(listed.filter((row) => row.status === "active").map(withProfile)
      .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || nameOf(a.profile).localeCompare(nameOf(b.profile))));
  }, [groupId, user]);

  const refresh = async () => {
    try {
      await Promise.all([loadGroups(), loadGroup()]);
    } catch (error) {
      console.error("[groups] Could not refresh group data", error);
      toast.error(tr("Could not refresh group data."));
    }
  };

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    setGroupTab("discussion");
    Promise.all([loadGroups(), loadGroup()])
      .catch((error: unknown) => {
        console.error("[groups] Could not load community groups", error);
        toast.error(tr("Could not load groups."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadGroups, loadGroup, user]);

  // Open "Your groups" first when there is nothing in the feed yet.
  useEffect(() => {
    if (!loading && !groupId && feed.length === 0) {
      setListTab(memberships.some((row) => row.status === "active") ? "yours" : "discover");
    }
  }, [loading, groupId, feed.length, memberships]);

  const createGroup = async () => {
    if (!user || saving || name.trim().length < 2) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.from("community_groups").insert({
        name: name.trim(), description: description.trim(), privacy, created_by: user.id,
      }).select("id").single();
      if (error) throw error;
      setCreateOpen(false);
      setName("");
      setDescription("");
      setPrivacy("public");
      toast.success(tr("Group created."));
      navigate(`/groups/${data.id}`);
    } catch (error) {
      console.error("[groups] Could not create group", error);
      toast.error(tr("Could not create group."));
    } finally {
      setSaving(false);
    }
  };

  const joinGroup = async (target: CommunityGroup) => {
    if (joiningId) return;
    setJoiningId(target.id);
    try {
      const { data, error } = await supabase.rpc("join_community_group", { p_group_id: target.id });
      if (error) throw error;
      toast.success(data === "active" ? tr("You joined {name}.", { name: target.name }) : tr("Join request sent."));
      await refresh();
    } catch (error) {
      console.error("[groups] Could not join group", error);
      toast.error(tr("Could not join this group."));
    } finally {
      setJoiningId(null);
    }
  };

  const leaveGroup = async () => {
    if (!group || !window.confirm(tr("Leave {name}?", { name: group.name }))) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("leave_community_group", { p_group_id: group.id });
      if (error) throw error;
      toast.success(tr("You left the group."));
      navigate("/groups");
    } catch (error) {
      console.error("[groups] Could not leave group", error);
      const message = typeof error === "object" && error && "message" in error ? String(error.message) : "";
      toast.error(message.includes("owner")
        ? tr("Group owners cannot leave until they delete the group.")
        : tr("Could not leave the group."));
    } finally {
      setSaving(false);
    }
  };

  const publishPost = async () => {
    if (!user || !group || !postText.trim() || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("community_group_posts").insert({
        group_id: group.id, user_id: user.id, body: postText.trim(),
      });
      if (error) throw error;
      setPostText("");
      await loadGroup();
    } catch (error) {
      console.error("[groups] Could not publish group post", error);
      toast.error(tr("Could not publish the post."));
    } finally {
      setSaving(false);
    }
  };

  const reviewMember = async (targetId: string, accept: boolean) => {
    if (!group) return;
    try {
      const { error } = await supabase.rpc("review_community_group_member", {
        p_group_id: group.id, p_user_id: targetId, p_accept: accept,
      });
      if (error) throw error;
      toast.success(accept ? tr("Membership approved.") : tr("Request declined."));
      await refresh();
    } catch (error) {
      console.error("[groups] Could not review membership request", error);
      toast.error(tr("Could not update membership request."));
    }
  };

  const setModerator = async (targetId: string, makeModerator: boolean) => {
    if (!group) return;
    try {
      const { error } = await supabase.rpc("set_community_group_moderator", {
        p_group_id: group.id,
        p_user_id: targetId,
        p_make_moderator: makeModerator,
      });
      if (error) throw error;
      toast.success(makeModerator ? tr("Moderator added.") : tr("Moderator removed."));
      await refresh();
    } catch (error) {
      console.error("[groups] Could not update moderator role", error);
      toast.error(tr("Could not update moderator role."));
    }
  };

  const deleteGroup = async () => {
    if (!group || !window.confirm(tr("Delete \"{name}\" and its posts? This cannot be undone.", { name: group.name }))) return;
    const { error } = await supabase.from("community_groups").delete().eq("id", group.id);
    if (error) {
      console.error("[groups] Could not delete group", error);
      toast.error(tr("Could not delete the group."));
      return;
    }
    toast.success(tr("Group deleted."));
    navigate("/groups");
  };

  const deletePost = async (postId: string) => {
    const { error } = await supabase.from("community_group_posts").delete().eq("id", postId);
    if (error) {
      console.error("[groups] Could not remove group post", error);
      toast.error(tr("Could not remove post."));
      return;
    }
    setPosts((current) => current.filter((post) => post.id !== postId));
    setFeed((current) => current.filter((post) => post.id !== postId));
  };

  const matches = (item: CommunityGroup) => {
    const needle = query.trim().toLowerCase();
    return !needle || item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle);
  };
  const yourGroups = groups.filter((item) => {
    const status = membershipByGroup.get(item.id)?.status;
    return (status === "active" || status === "pending") && matches(item);
  });
  const discoverGroups = groups.filter((item) => {
    const status = membershipByGroup.get(item.id)?.status;
    return status !== "active" && status !== "pending" && matches(item);
  });

  const emptyState = (icon: ReactNode, title: string, text: string, action?: ReactNode) => (
    <Card className="flex flex-col items-center gap-2 p-8 text-center">
      <span className="text-muted-foreground">{icon}</span>
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
      {action}
    </Card>
  );

  const postCard = (post: PostWithAuthor, canRemove: boolean, showGroup: boolean) => (
    <Card key={post.id} className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <Link to={`/profile/${post.user_id}`}><PersonAvatar profile={post.author} /></Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">
            <Link to={`/profile/${post.user_id}`} className="font-semibold hover:underline">{nameOf(post.author)}</Link>
            {showGroup && post.groupName && <>
              <span className="text-muted-foreground"> ▸ </span>
              <Link to={`/groups/${post.group_id}`} className="font-semibold hover:underline">{post.groupName}</Link>
            </>}
          </p>
          <time className="text-xs text-muted-foreground" dateTime={post.created_at} title={new Date(post.created_at).toLocaleString()}>{ago(post.created_at)}</time>
        </div>
        {canRemove && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Post options")}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem className="text-destructive" onClick={() => void deletePost(post.id)}><Trash2 className="mr-2 h-4 w-4" />{tr("Remove post")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{post.body}</p>
      <ReportButton type="group_post" id={post.id} ownerId={post.user_id} />
    </Card>
  );

  const groupRow = (item: CommunityGroup, action: ReactNode) => (
    <Card key={item.id} className="flex items-center gap-3 p-3 transition-colors hover:bg-accent/30">
      <Link to={`/groups/${item.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <GroupBadge group={item} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{item.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            <PrivacyLabel privacy={item.privacy} />{item.description && ` · ${item.description}`}
          </span>
        </span>
      </Link>
      {action}
    </Card>
  );

  const listView = (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{tr("Groups")}</h1>
          <p className="text-sm text-muted-foreground">{tr("Find your community or start one.")}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" />{tr("Create group")}</Button>
      </div>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Search groups")} className="pl-9" aria-label={tr("Search groups")} />
      </div>
      <Tabs value={listTab} onValueChange={(value) => setListTab(value as ListTab)}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="feed"><Newspaper className="mr-1.5 hidden h-4 w-4 sm:inline" />{tr("Your feed")}</TabsTrigger>
          <TabsTrigger value="yours"><UsersRound className="mr-1.5 hidden h-4 w-4 sm:inline" />{tr("Your groups")}</TabsTrigger>
          <TabsTrigger value="discover"><Search className="mr-1.5 hidden h-4 w-4 sm:inline" />{tr("Discover")}</TabsTrigger>
        </TabsList>

        <TabsContent value="feed" className="mt-4 space-y-3">
          {feed.length ? feed.map((post) => postCard(post, post.user_id === user?.id, true))
            : emptyState(<Newspaper className="h-8 w-8" />, tr("Your feed is quiet"),
              tr("Posts from groups you join will show up here."),
              <Button size="sm" variant="outline" className="mt-2" onClick={() => setListTab("discover")}>{tr("Discover groups")}</Button>)}
        </TabsContent>

        <TabsContent value="yours" className="mt-4 space-y-2">
          {yourGroups.length ? yourGroups.map((item) => groupRow(item,
            membershipByGroup.get(item.id)?.status === "pending"
              ? <Badge variant="secondary" className="shrink-0">{tr("Pending")}</Badge>
              : membershipByGroup.get(item.id)?.role !== "member"
                ? <Badge variant="outline" className="shrink-0 capitalize">{membershipByGroup.get(item.id)?.role}</Badge>
                : null,
          )) : emptyState(<UsersRound className="h-8 w-8" />, query ? tr("No matching groups") : tr("You haven't joined any groups"),
            tr("Join a group to post and talk with people who share your interests."),
            <Button size="sm" variant="outline" className="mt-2" onClick={() => setListTab("discover")}>{tr("Discover groups")}</Button>)}
        </TabsContent>

        <TabsContent value="discover" className="mt-4">
          {discoverGroups.length ? <div className="grid gap-3 sm:grid-cols-2">
            {discoverGroups.map((item) => <Card key={item.id} className="flex flex-col overflow-hidden">
              <Link to={`/groups/${item.id}`} className={`flex h-24 items-end bg-gradient-to-br p-3 ${coverFor(item.id)}`}>
                <span className="text-3xl font-black text-white/90 drop-shadow">{item.name[0]?.toUpperCase()}</span>
              </Link>
              <div className="flex flex-1 flex-col gap-2 p-3">
                <Link to={`/groups/${item.id}`} className="min-w-0">
                  <span className="block truncate font-semibold hover:underline">{item.name}</span>
                  <span className="block text-xs text-muted-foreground"><PrivacyLabel privacy={item.privacy} /></span>
                </Link>
                <p className="line-clamp-2 text-sm text-muted-foreground">{item.description || tr("A PIXEL community group.")}</p>
                <Button size="sm" variant="secondary" className="mt-auto" disabled={joiningId === item.id} onClick={() => void joinGroup(item)}>
                  {membershipByGroup.get(item.id)?.status === "declined" || item.privacy === "private" ? tr("Request to join") : tr("Join group")}
                </Button>
              </div>
            </Card>)}
          </div> : emptyState(<Search className="h-8 w-8" />, query ? tr("No matching groups") : tr("No new groups to discover"),
            tr("Start one and invite people to join."),
            <Button size="sm" className="mt-2" onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" />{tr("Create group")}</Button>)}
        </TabsContent>
      </Tabs>
    </>
  );

  const groupView = group && (
    <div className="space-y-4">
      <Button asChild size="sm" variant="ghost" className="-ml-2"><Link to="/groups"><ArrowLeft className="mr-1 h-4 w-4" />{tr("All groups")}</Link></Button>
      <Card className="overflow-hidden">
        <div className={`h-32 bg-gradient-to-br sm:h-44 ${coverFor(group.id)}`} />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-bold sm:text-3xl">{group.name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                <PrivacyLabel privacy={group.privacy} />
                {membership?.status === "active" && <> {membership.role === "member" ? tr("· You're a member") : tr("· You're the {role}", { role: trText(membership.role) })}</>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!membership && <Button disabled={joiningId === group.id} onClick={() => void joinGroup(group)}><Users className="mr-2 h-4 w-4" />{group.privacy === "private" ? tr("Request to join") : tr("Join group")}</Button>}
              {membership?.status === "pending" && <Button variant="secondary" disabled>{tr("Request pending")}</Button>}
              {membership?.status === "declined" && <Button disabled={joiningId === group.id} onClick={() => void joinGroup(group)}>{tr("Request again")}</Button>}
              {membership?.status === "active" && membership.role !== "owner" && <Button variant="secondary" disabled={saving} onClick={() => void leaveGroup()}>{tr("Leave group")}</Button>}
              {membership?.role === "owner" && <Button variant="destructive" onClick={() => void deleteGroup()}><Trash2 className="mr-2 h-4 w-4" />{tr("Delete group")}</Button>}
            </div>
          </div>
        </div>
      </Card>

      <Tabs value={groupTab} onValueChange={setGroupTab}>
        <TabsList className={`grid w-full ${isAdmin ? "grid-cols-3" : "grid-cols-2"}`}>
          <TabsTrigger value="discussion">{tr("Discussion")}</TabsTrigger>
          <TabsTrigger value="about">{tr("About")}</TabsTrigger>
          {isAdmin && <TabsTrigger value="members">
            {tr("Members")}{requests.length > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">{requests.length}</span>}
          </TabsTrigger>}
        </TabsList>

        <TabsContent value="discussion" className="mt-4 space-y-3">
          {membership?.status === "active" ? <>
            <Card className="space-y-3 p-4">
              <div className="flex gap-3">
                <PersonAvatar profile={me} />
                <Textarea value={postText} onChange={(event) => setPostText(event.target.value)} maxLength={5000}
                  placeholder={tr("Write something…")} className="min-h-[80px] flex-1 resize-none" aria-label={tr("Write a group post")} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{postText.length > 4500 && tr("{value} characters left", { value: 5000 - postText.length })}</span>
                <Button onClick={() => void publishPost()} disabled={!postText.trim() || saving}>{tr("Post##button")}</Button>
              </div>
            </Card>
            {posts.length ? posts.map((post) => postCard(post, post.user_id === user?.id || isAdmin, false))
              : emptyState(<Newspaper className="h-8 w-8" />, tr("No posts yet"), tr("Start the conversation."))}
          </> : emptyState(<LockKeyhole className="h-8 w-8" />,
            membership?.status === "pending" ? tr("Request sent") : tr("Join to see the discussion"),
            membership?.status === "pending"
              ? tr("A group admin needs to approve your request.")
              : tr("Only members can see and write posts in this group."))}
        </TabsContent>

        <TabsContent value="about" className="mt-4">
          <Card className="space-y-4 p-5">
            <h2 className="font-semibold">{tr("About this group")}</h2>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{group.description || tr("No description yet.")}</p>
            <div className="space-y-3 text-sm">
              <p className="flex gap-3">
                {group.privacy === "private" ? <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" /> : <Globe className="mt-0.5 h-4 w-4 shrink-0" />}
                <span><span className="font-medium">{group.privacy === "private" ? tr("Private") : tr("Public##group")}</span><br />
                  <span className="text-muted-foreground">{group.privacy === "private"
                    ? tr("Admins approve who joins. Only members can see posts.")
                    : tr("Anyone can join. Only members can see posts.")}</span></span>
              </p>
              <p className="flex gap-3"><Shield className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="text-muted-foreground">{tr("Created {ago}", { ago: ago(group.created_at) })}</span></p>
              <ReportButton type="group" id={group.id} ownerId={group.created_by} />
            </div>
          </Card>
        </TabsContent>

        {isAdmin && <TabsContent value="members" className="mt-4 space-y-4">
          {requests.length > 0 && <Card className="space-y-3 p-4">
            <h2 className="font-semibold">{tr("Requests to join ({count})", { count: requests.length })}</h2>
            {requests.map((request) => <div key={request.user_id} className="flex items-center gap-3">
              <Link to={`/profile/${request.user_id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <PersonAvatar profile={request.profile} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{nameOf(request.profile)}</span>
                  <span className="block text-xs text-muted-foreground">{tr("Asked {ago}", { ago: ago(request.created_at) })}</span>
                </span>
              </Link>
              <Button size="sm" onClick={() => void reviewMember(request.user_id, true)}>{tr("Approve")}</Button>
              <Button size="sm" variant="secondary" onClick={() => void reviewMember(request.user_id, false)}>{tr("Decline")}</Button>
            </div>)}
          </Card>}
          <Card className="space-y-3 p-4">
            <h2 className="font-semibold">{tr("Members ({count})", { count: groupMembers.length })}</h2>
            {groupMembers.map((member) => <div key={member.user_id} className="flex items-center gap-3">
              <Link to={`/profile/${member.user_id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <PersonAvatar profile={member.profile} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{nameOf(member.profile)}</span>
                  <span className="block text-xs text-muted-foreground">{member.role === "member" ? tr("Joined {ago}", { ago: ago(member.created_at) }) : member.role === "owner" ? tr("Owner") : tr("Moderator")}</span>
                </span>
              </Link>
              {membership?.role === "owner" && member.role !== "owner" && <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Manage {nameOf}", { nameOf: nameOf(member.profile) })}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void setModerator(member.user_id, member.role !== "moderator")}>
                    <Shield className="mr-2 h-4 w-4" />{member.role === "moderator" ? tr("Remove as moderator") : tr("Make moderator")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>}
            </div>)}
          </Card>
        </TabsContent>}
      </Tabs>
    </div>
  );

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-3xl px-4 py-6">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-40" />
            {Array.from({ length: 4 }, (_, index) => <Card key={index} className="flex items-center gap-3 p-3"><Skeleton className="h-12 w-12 rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div></Card>)}
          </div>
        ) : groupId && !group ? (
          <div className="space-y-4">
            <Button asChild size="sm" variant="ghost" className="-ml-2"><Link to="/groups"><ArrowLeft className="mr-1 h-4 w-4" />{tr("All groups")}</Link></Button>
            {emptyState(<LockKeyhole className="h-8 w-8" />, tr("Group unavailable"), tr("It may have been deleted, or it's private and you're not a member."))}
          </div>
        ) : groupId ? groupView : listView}
      </main>
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Create group")}</DialogTitle>
            <DialogDescription>{tr("Bring people together around a shared interest.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder={tr("Group name")} aria-label={tr("Group name")} />
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} placeholder={tr("What is this group about?")} aria-label={tr("Group description")} />
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={tr("Privacy")}>
              {(["public", "private"] as const).map((option) => (
                <button key={option} type="button" role="radio" aria-checked={privacy === option} onClick={() => setPrivacy(option)}
                  className={`rounded-lg border p-3 text-left text-sm transition-colors ${privacy === option ? "border-primary bg-primary/10" : "border-input hover:bg-accent/30"}`}>
                  <span className="flex items-center gap-1.5 font-medium">
                    {option === "private" ? <LockKeyhole className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
                    {option === "private" ? tr("Private") : tr("Public##group")}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {option === "private" ? tr("Admins approve new members.") : tr("Anyone can join.")}
                  </span>
                </button>
              ))}
            </div>
            <Button className="w-full" disabled={saving || name.trim().length < 2} onClick={() => void createGroup()}>{saving ? tr("Creating…") : tr("Create group")}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <BottomNav />
    </div>
  );
};

export default Groups;
