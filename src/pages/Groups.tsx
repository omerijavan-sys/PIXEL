import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, LockKeyhole, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type CommunityGroup = Tables<"community_groups">;
type GroupMember = Tables<"community_group_members">;
type GroupPost = Tables<"community_group_posts">;
type GroupMemberProfile = GroupMember & { username: string };

const Groups = () => {
  const { groupId } = useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [memberships, setMemberships] = useState<GroupMember[]>([]);
  const [group, setGroup] = useState<CommunityGroup | null>(null);
  const [membership, setMembership] = useState<GroupMember | null>(null);
  const [posts, setPosts] = useState<(GroupPost & { username: string })[]>([]);
  const [requests, setRequests] = useState<(GroupMember & { username: string })[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMemberProfile[]>([]);
  const [postText, setPostText] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState<"public" | "private">("public");
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const membershipByGroup = useMemo(
    () => new Map(memberships.map((item) => [item.group_id, item])),
    [memberships],
  );

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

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

    const { data: memberRows, error: memberError } = await supabase
      .from("community_group_members").select("*").eq("group_id", groupId);
    if (memberError) throw memberError;
    const ownMembership = memberRows?.find((row) => row.user_id === user.id) ?? null;
    setMembership(ownMembership);

    if (ownMembership?.status === "active") {
      const { data: postRows, error: postError } = await supabase
        .from("community_group_posts").select("*").eq("group_id", groupId)
        .order("created_at", { ascending: false }).limit(50);
      if (postError) throw postError;
      const userIds = [...new Set((postRows ?? []).map((post) => post.user_id))];
      const { data: profiles, error: profileError } = userIds.length
        ? await supabase.from("profiles").select("id, username").in("id", userIds)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
      setPosts((postRows ?? []).map((post) => ({ ...post, username: usernames.get(post.user_id) ?? "member" })));
    } else {
      setPosts([]);
    }

    if (ownMembership?.status === "active" && ["owner", "moderator"].includes(ownMembership.role)) {
      const pending = (memberRows ?? []).filter((row) => row.status === "pending");
      const activeMembers = (memberRows ?? []).filter((row) => row.status === "active");
      const visibleMembers = [...pending, ...activeMembers];
      const { data: profiles, error: profileError } = visibleMembers.length
        ? await supabase.from("profiles").select("id, username").in("id", visibleMembers.map((row) => row.user_id))
        : { data: [], error: null };
      if (profileError) throw profileError;
      const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
      setRequests(pending.map((row) => ({ ...row, username: usernames.get(row.user_id) ?? "member" })));
      setGroupMembers(activeMembers.map((row) => ({ ...row, username: usernames.get(row.user_id) ?? "member" })));
    } else {
      setRequests([]);
      setGroupMembers([]);
    }
  }, [groupId, user]);

  const refresh = async () => {
    try {
      await Promise.all([loadGroups(), loadGroup()]);
    } catch (error) {
      console.error("[groups] Could not refresh group data", error);
      toast.error("Could not refresh group data.");
    }
  };

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    Promise.all([loadGroups(), loadGroup()])
      .catch((error: unknown) => {
        console.error("[groups] Could not load community groups", error);
        toast.error("Could not load groups.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadGroups, loadGroup, user]);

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
      toast.success("Group created.");
      navigate(`/groups/${data.id}`);
    } catch (error) {
      console.error("[groups] Could not create group", error);
      toast.error("Could not create group.");
    } finally {
      setSaving(false);
    }
  };

  const joinGroup = async () => {
    if (!group) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("join_community_group", { p_group_id: group.id });
      if (error) throw error;
      toast.success(data === "active" ? "You joined the group." : "Join request sent.");
      await refresh();
    } catch (error) {
      console.error("[groups] Could not join group", error);
      toast.error("Could not join this group.");
    } finally {
      setSaving(false);
    }
  };

  const leaveGroup = async () => {
    if (!group) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("leave_community_group", { p_group_id: group.id });
      if (error) throw error;
      toast.success("You left the group.");
      navigate("/groups");
      await refresh();
    } catch (error) {
      console.error("[groups] Could not leave group", error);
      toast.error(error instanceof Error && error.message.includes("owner")
        ? "Group owners cannot leave until they delete the group."
        : "Could not leave the group.");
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
      toast.error("Could not publish the post.");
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
      toast.success(accept ? "Membership approved." : "Request declined.");
      await refresh();
    } catch (error) {
      console.error("[groups] Could not review membership request", error);
      toast.error("Could not update membership request.");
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
      toast.success(makeModerator ? "Moderator added." : "Moderator removed.");
      await refresh();
    } catch (error) {
      console.error("[groups] Could not update moderator role", error);
      toast.error("Could not update moderator role.");
    }
  };

  const deleteGroup = async () => {
    if (!group || !window.confirm(`Delete "${group.name}" and its posts? This cannot be undone.`)) return;
    const { error } = await supabase.from("community_groups").delete().eq("id", group.id);
    if (error) {
      console.error("[groups] Could not delete group", error);
      toast.error("Could not delete the group.");
      return;
    }
    toast.success("Group deleted.");
    navigate("/groups");
    await refresh();
  };

  const deletePost = async (postId: string) => {
    const { error } = await supabase.from("community_group_posts").delete().eq("id", postId);
    if (error) {
      console.error("[groups] Could not remove group post", error);
      toast.error("Could not remove post.");
      return;
    }
    setPosts((current) => current.filter((post) => post.id !== postId));
  };

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-3xl px-4 py-6">
        {groupId ? (
          <div className="mb-5 flex items-center gap-3">
            <Button asChild size="icon" variant="ghost"><Link to="/groups" aria-label="All groups"><ArrowLeft className="h-5 w-5" /></Link></Button>
            <h1 className="text-xl font-bold">Community group</h1>
          </div>
        ) : (
          <div className="mb-6 flex items-center justify-between gap-3">
            <div><h1 className="text-2xl font-bold">Groups</h1><p className="text-sm text-muted-foreground">Find your community or start one.</p></div>
            <Button onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" />Create</Button>
          </div>
        )}

        {loading ? <Card className="p-8 text-center text-muted-foreground">Loading groups…</Card>
          : groupId && !group ? (
            <Card className="p-8 text-center"><p className="font-medium">Group unavailable</p><p className="mt-1 text-sm text-muted-foreground">It may have been deleted, or you may not have access.</p></Card>
          ) : group ? (
            <div className="space-y-5">
              <Card className="space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-2xl font-bold">{group.name}{group.privacy === "private" && <LockKeyhole className="h-4 w-4" />}</h2>
                    {group.description && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{group.description}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {membership?.role === "owner" && <Button variant="destructive" size="sm" onClick={() => void deleteGroup()}>Delete group</Button>}
                    {membership?.status === "active" && membership.role !== "owner" && <Button variant="outline" size="sm" disabled={saving} onClick={() => void leaveGroup()}>Leave group</Button>}
                    {!membership && <Button size="sm" disabled={saving} onClick={() => void joinGroup()}>{group.privacy === "private" ? "Request to join" : "Join group"}</Button>}
                    {membership?.status === "pending" && <Button variant="outline" size="sm" disabled>Request pending</Button>}
                    {membership?.status === "declined" && <Button size="sm" disabled={saving} onClick={() => void joinGroup()}>Request again</Button>}
                  </div>
                </div>
              </Card>

              {requests.length > 0 && <Card className="space-y-3 p-4">
                <h3 className="font-semibold">Membership requests</h3>
                {requests.map((request) => <div key={request.user_id} className="flex items-center justify-between gap-3">
                  <Link className="text-sm hover:underline" to={`/profile/${request.user_id}`}>@{request.username}</Link>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void reviewMember(request.user_id, true)}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => void reviewMember(request.user_id, false)}>Decline</Button>
                  </div>
                </div>)}
              </Card>}

              {membership?.role === "owner" && groupMembers.length > 0 && <Card className="space-y-3 p-4">
                <h3 className="font-semibold">Members and moderators</h3>
                {groupMembers.filter((member) => member.role !== "owner").map((member) => <div key={member.user_id} className="flex items-center justify-between gap-3">
                  <Link className="text-sm hover:underline" to={`/profile/${member.user_id}`}>@{member.username}</Link>
                  <div className="flex items-center gap-2">
                    <span className="text-xs capitalize text-muted-foreground">{member.role}</span>
                    <Button size="sm" variant="outline" onClick={() => void setModerator(member.user_id, member.role !== "moderator")}>
                      {member.role === "moderator" ? "Remove moderator" : "Make moderator"}
                    </Button>
                  </div>
                </div>)}
              </Card>}

              {membership?.status === "active" ? <>
                <Card className="space-y-3 p-4">
                  <Textarea value={postText} onChange={(event) => setPostText(event.target.value)} maxLength={5000} placeholder="Share something with this group…" />
                  <div className="flex justify-end"><Button onClick={() => void publishPost()} disabled={!postText.trim() || saving}>Post</Button></div>
                </Card>
                {posts.length ? posts.map((post) => <Card key={post.id} className="space-y-3 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <Link className="text-sm font-semibold hover:underline" to={`/profile/${post.user_id}`}>@{post.username}</Link>
                    <div className="flex items-center gap-3">
                      <time className="text-xs text-muted-foreground">{new Date(post.created_at).toLocaleString()}</time>
                      {(post.user_id === user?.id || membership.role === "owner" || membership.role === "moderator") &&
                        <Button variant="ghost" size="sm" onClick={() => void deletePost(post.id)}>Remove</Button>}
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap text-sm">{post.body}</p>
                </Card>) : <Card className="p-8 text-center text-sm text-muted-foreground">No posts yet. Start the conversation.</Card>}
              </> : <Card className="p-8 text-center">
                <LockKeyhole className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                <p className="font-medium">{membership?.status === "pending" ? "Your request is waiting for moderator approval." : "Join this group to see posts and participate."}</p>
              </Card>}
            </div>
          ) : groups.length === 0 ? (
            <Card className="p-8 text-center"><Users className="mx-auto mb-3 h-8 w-8 text-muted-foreground" /><p className="font-medium">No community groups yet</p><p className="mt-1 text-sm text-muted-foreground">Create a group to bring people together.</p></Card>
          ) : <div className="space-y-3">{groups.map((item) => {
            const status = membershipByGroup.get(item.id)?.status;
            return <Link key={item.id} to={`/groups/${item.id}`}><Card className="mb-3 flex items-center justify-between gap-4 p-4 transition-colors hover:bg-accent/30">
              <div><h2 className="flex items-center gap-2 font-semibold">{item.name}{item.privacy === "private" && <LockKeyhole className="h-3.5 w-3.5 text-muted-foreground" />}</h2>
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.description || "A PIXEL community group."}</p></div>
              <span className="shrink-0 text-xs text-muted-foreground">{status === "active" ? "Member" : status === "pending" ? "Pending" : item.privacy === "private" ? "Private" : "Open"}</span>
            </Card></Link>;
          })}</div>}
      </main>
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent><DialogHeader><DialogTitle>Create a community group</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Group name" />
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} placeholder="What is this group about?" />
            <label className="block space-y-1 text-sm"><span className="font-medium">Privacy</span>
              <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={privacy} onChange={(event) => setPrivacy(event.target.value as "public" | "private")}>
                <option value="public">Public — anyone can join</option><option value="private">Private — moderator approval required</option>
              </select>
            </label>
            <Button className="w-full" disabled={saving || name.trim().length < 2} onClick={() => void createGroup()}>{saving ? "Creating…" : "Create group"}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <BottomNav />
    </div>
  );
};

export default Groups;
