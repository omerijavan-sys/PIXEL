import { useCallback, useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimeAI } from "@/components/PrimeAI";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2, Grid, Settings, Trash2, Play, BadgeCheck } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";

interface SuggestedProfile {
  id: string;
  username: string;
  avatar_url: string | null;
  is_private: boolean;
}

type FriendStatus = "self" | "none" | "incoming" | "outgoing" | "friends";
type ProfilePreview = "owner" | "public" | "friend";

const Profile = () => {
  const { userId: userIdParam } = useParams();
  const { user, loading: authLoading } = useAuth();
  const userId = userIdParam && userIdParam !== "undefined" ? userIdParam : user?.id;
  const navigate = useNavigate();
  const [profile, setProfile] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followRequested, setFollowRequested] = useState(false);
  const [friendStatus, setFriendStatus] = useState<FriendStatus>("none");
  const [mutualFriends, setMutualFriends] = useState(0);
  const [previewMode, setPreviewMode] = useState<ProfilePreview>("owner");
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editWebsite, setEditWebsite] = useState("");
  const [saving, setSaving] = useState(false);
  const [suggested, setSuggested] = useState<SuggestedProfile[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followRequestIds, setFollowRequestIds] = useState<Set<string>>(new Set());

  const isOwnProfile = user?.id === userId;
  const isPreviewing = isOwnProfile && previewMode !== "owner";

  const loadFriendship = useCallback(async () => {
    if (!user || !userId) return;
    if (user.id === userId) {
      setFriendStatus("self");
      setMutualFriends(0);
      return;
    }
    const [{ data: status, error: statusError }, { data: mutualCount, error: mutualError }] = await Promise.all([
      supabase.rpc("get_friend_status", { p_other_user: userId }),
      supabase.rpc("get_mutual_friend_count", { p_other_user: userId }),
    ]);
    if (statusError) {
      console.error("[profile] Could not load friendship status", statusError);
      return;
    }
    if (mutualError) {
      console.error("[profile] Could not load mutual friends", mutualError);
      return;
    }
    if (status === "self" || status === "none" || status === "incoming" || status === "outgoing" || status === "friends") {
      setFriendStatus(status);
    }
    setMutualFriends(mutualCount ?? 0);
  }, [user, userId]);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (userId) {
      fetchProfile();
      fetchPosts();
      fetchFollowStats();
      checkIfFollowing();
      void loadFriendship();
      if (user) fetchSuggested();
    }
  }, [userId, user, loadFriendship]);

  const fetchProfile = async () => {
    try {
      const { data, error } = await supabase.from("profiles").select("*").eq("id", userId).single();
      if (error) throw error;
      setProfile(data);
    } catch {
      console.error("Error fetching profile");
    } finally {
      setLoading(false);
    }
  };

  const fetchPosts = async () => {
    try {
      const { data, error } = await supabase
        .from("posts")
        .select("id, image_url, video_url, media_type, caption, created_at, user_id")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setPosts(data || []);
    } catch {
      console.error("Error fetching posts");
    }
  };

  const fetchFollowStats = async () => {
    try {
      const { count: followersCount } = await supabase.from("follows").select("*", { count: "exact", head: true }).eq("following_id", userId);
      const { count: followingCount } = await supabase.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", userId);
      setFollowers(followersCount || 0);
      setFollowing(followingCount || 0);
    } catch {}
  };

  const checkIfFollowing = async () => {
    if (!user || isOwnProfile) return;
    try {
      const { data } = await supabase.from("follows").select("*").eq("follower_id", user.id).eq("following_id", userId).maybeSingle();
      setIsFollowing(!!data);
      if (!data) {
        const { data: request, error } = await supabase
          .from("follow_requests")
          .select("requester_id")
          .eq("requester_id", user.id)
          .eq("target_id", userId)
          .maybeSingle();
        if (error) throw error;
        setFollowRequested(!!request);
      } else {
        setFollowRequested(false);
      }
    } catch (error) {
      console.error("[profile] Could not load follow status", error);
    }
  };

  const handleFriendAction = async (action: "send" | "accept" | "decline" | "cancel" | "remove") => {
    if (!user || !userId || friendStatus === "self") return;
    if (action === "remove" && !window.confirm("Remove this friend?")) return;
    try {
      if (action === "send") {
        const { data, error } = await supabase.rpc("send_friend_request", { p_target_id: userId });
        if (error) throw error;
        if (data === "incoming") {
          setFriendStatus("incoming");
          toast.info("They already sent you a request. Accept it to become friends.");
          return;
        }
        setFriendStatus(data === "friends" ? "friends" : "outgoing");
        toast.success(data === "friends" ? "You are already friends." : "Friend request sent.");
      } else if (action === "accept" || action === "decline") {
        const { error } = await supabase.rpc("respond_to_friend_request", {
          p_sender_id: userId,
          p_accept: action === "accept",
        });
        if (error) throw error;
        toast.success(action === "accept" ? "Friend request accepted." : "Friend request declined.");
        await loadFriendship();
      } else if (action === "cancel") {
        const { error } = await supabase.rpc("cancel_friend_request", { p_target_id: userId });
        if (error) throw error;
        setFriendStatus("none");
      } else {
        const { error } = await supabase.rpc("remove_friend", { p_target_id: userId });
        if (error) throw error;
        setFriendStatus("none");
        setMutualFriends(0);
        toast.success("Friend removed.");
      }
    } catch (error) {
      console.error("[profile] Could not update friendship", error);
      toast.error("Could not update friend status.");
    }
  };

  const fetchSuggested = async () => {
    if (!user) return;
    try {
      // Get who user already follows
      const { data: followData } = await supabase.from("follows").select("following_id").eq("follower_id", user.id);
      const followedIds = new Set((followData || []).map((f: any) => f.following_id));
      setFollowingIds(followedIds);

      // Get suggested people (not already followed, not self)
      const { data } = await supabase.from("profiles").select("id, username, avatar_url, is_private").neq("id", user.id).limit(20);
      const notFollowed = (data || []).filter((p: any) => !followedIds.has(p.id)).slice(0, 10);
      setSuggested(notFollowed);
      const { data: requests, error: requestsError } = await supabase
        .from("follow_requests")
        .select("target_id")
        .eq("requester_id", user.id);
      if (requestsError) throw requestsError;
      setFollowRequestIds(new Set((requests ?? []).map((request) => request.target_id)));
    } catch {}
  };

  const handleFollow = async () => {
    if (!user || !userId) return;
    try {
      if (isFollowing) {
        const { error } = await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", userId);
        if (error) throw error;
        setIsFollowing(false);
        setFollowers((prev) => prev - 1);
        toast.success("Unfollowed");
      } else if (followRequested) {
        const { error } = await supabase.from("follow_requests").delete().eq("requester_id", user.id).eq("target_id", userId);
        if (error) throw error;
        setFollowRequested(false);
        toast.success("Follow request cancelled");
      } else {
        const { data, error } = await supabase.rpc("request_to_follow", { p_target_id: userId });
        if (error) throw error;
        if (data === "requested") {
          setFollowRequested(true);
          toast.success("Follow request sent");
        } else {
          setIsFollowing(true);
          setFollowers((prev) => prev + 1);
          toast.success("Following");
        }
      }
    } catch {
      toast.error("Could not update follow status");
    }
  };

  const handleFollowSuggested = async (targetId: string) => {
    if (!user) return;
    try {
      if (followingIds.has(targetId)) {
        const { error } = await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", targetId);
        if (error) throw error;
        setFollowingIds(prev => { const n = new Set(prev); n.delete(targetId); return n; });
      } else if (followRequestIds.has(targetId)) {
        const { error } = await supabase.from("follow_requests").delete().eq("requester_id", user.id).eq("target_id", targetId);
        if (error) throw error;
        setFollowRequestIds(prev => { const n = new Set(prev); n.delete(targetId); return n; });
      } else {
        const { data, error } = await supabase.rpc("request_to_follow", { p_target_id: targetId });
        if (error) throw error;
        if (data === "requested") setFollowRequestIds(prev => new Set(prev).add(targetId));
        else setFollowingIds(prev => new Set(prev).add(targetId));
      }
    } catch {
      toast.error("Failed");
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!user || !isOwnProfile) return;
    try {
      const { error } = await supabase.from("posts").delete().eq("id", postId);
      if (error) throw error;
      toast.success("Post deleted");
      setPosts(prev => prev.filter(p => p.id !== postId));
    } catch {
      toast.error("Failed to delete post");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen relative z-10">
        <Header />
        <div className="container mx-auto px-4 py-8 text-center">
          <p className="text-muted-foreground">Profile not found</p>
        </div>
      </div>
    );
  }

  const previewCanSeePosts = !isPreviewing
    || previewMode === "friend"
    || (!profile.is_private && !profile.profile_locked);
  const visiblePosts = previewCanSeePosts ? posts : [];

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-4xl">
        <div className="mb-8">
          <div className="flex items-start gap-4 sm:gap-8 mb-6">
            {isOwnProfile ? (
              <AvatarUpload userId={userId!} currentAvatarUrl={profile.avatar_url} username={profile.username} onUploadComplete={fetchProfile} />
            ) : (
              <Avatar className="h-20 w-20 sm:h-32 sm:w-32">
                <AvatarImage src={profile.avatar_url} />
                <AvatarFallback className="text-3xl">{profile.username.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
            )}

            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2 sm:gap-4 mb-4">
                <h1 className="flex items-center gap-1.5 text-lg font-semibold sm:text-2xl">
                  {profile.username}
                  {profile.pixel_verified && <BadgeCheck aria-label="PIXEL Verified" title="PIXEL Verified" className="h-5 w-5 shrink-0 text-primary" />}
                </h1>
                {isOwnProfile ? (
                  <>
                    {!isPreviewing && <Button variant="outline" size="sm" className="text-xs sm:text-sm h-8" onClick={() => {
                      setEditName(profile.full_name || "");
                      setEditBio(profile.bio || "");
                      setEditWebsite(profile.website || "");
                      setEditOpen(true);
                    }}>
                      <Settings className="h-4 w-4 mr-2" /> Edit Profile
                    </Button>}
                    <label className="flex items-center gap-2 text-xs">
                      <span>View as</span>
                      <select
                        className="h-8 rounded-md border border-input bg-background px-2"
                        value={previewMode}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value === "owner" || value === "public" || value === "friend") setPreviewMode(value);
                        }}
                        aria-label="Profile preview audience"
                      >
                        <option value="owner">Me</option>
                        <option value="public">Public</option>
                        <option value="friend">Friend</option>
                      </select>
                    </label>
                  </>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={handleFollow} variant={isFollowing || followRequested ? "outline" : "default"}
                      className={!isFollowing && !followRequested ? "bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)] hover:opacity-90" : ""}>
                      {isFollowing ? "Following" : followRequested ? "Requested" : "Follow"}
                    </Button>
                    {friendStatus === "none" && <Button variant="outline" onClick={() => void handleFriendAction("send")}>Add Friend</Button>}
                    {friendStatus === "outgoing" && <Button variant="outline" onClick={() => void handleFriendAction("cancel")}>Cancel Request</Button>}
                    {friendStatus === "incoming" && <>
                      <Button onClick={() => void handleFriendAction("accept")}>Accept Request</Button>
                      <Button variant="outline" onClick={() => void handleFriendAction("decline")}>Decline</Button>
                    </>}
                    {friendStatus === "friends" && <Button variant="outline" onClick={() => void handleFriendAction("remove")}>Friends · Remove</Button>}
                  </div>
                )}
              </div>

              <div className="flex gap-4 sm:gap-8 mb-4 text-sm sm:text-base">
                <div><span className="font-semibold">{visiblePosts.length}</span> posts</div>
                <div><span className="font-semibold">{followers}</span> followers</div>
                <div><span className="font-semibold">{following}</span> following</div>
                {!isOwnProfile && mutualFriends > 0 && <div><span className="font-semibold">{mutualFriends}</span> mutual friends</div>}
              </div>

              {profile.full_name && <p className="font-semibold">{profile.full_name}</p>}
              {profile.bio && <p className="text-sm mt-1">{profile.bio}</p>}
              {profile.website && (
                <a href={profile.website} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline">
                  {profile.website}
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Suggested People Bar */}
        {!isPreviewing && suggested.length > 0 && (
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-3 text-muted-foreground">Suggested for you</h3>
            <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
              {suggested.map((s) => (
                <div key={s.id} className="flex flex-col items-center gap-2 min-w-[80px]">
                  <Link to={`/profile/${s.id}`}>
                    <Avatar className="h-14 w-14">
                      <AvatarImage src={s.avatar_url || undefined} />
                      <AvatarFallback>{s.username[0]?.toUpperCase()}</AvatarFallback>
                    </Avatar>
                  </Link>
                  <span className="text-[10px] text-muted-foreground truncate max-w-[70px]">{s.username}</span>
                  <Button size="sm" variant={followingIds.has(s.id) || followRequestIds.has(s.id) ? "outline" : "default"}
                    className="h-7 text-[10px] px-3" onClick={() => handleFollowSuggested(s.id)}>
                    {followingIds.has(s.id) ? "Following" : followRequestIds.has(s.id) ? "Requested" : "Follow"}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="border-t pt-6">
          <div className="flex items-center justify-center gap-2 mb-6 text-sm font-semibold">
            <Grid className="h-4 w-4" /> POSTS
          </div>

          <div className="grid grid-cols-3 gap-1">
            {visiblePosts.map((post) => (
              <Card key={post.id} className="aspect-square overflow-hidden cursor-pointer hover:opacity-90 transition-opacity relative group">
                {post.media_type === "video" && post.video_url ? (
                  <div className="relative w-full h-full">
                    <ProtectedVideo src={post.video_url} bucket="posts" className="w-full h-full object-cover" muted />
                    <Play className="absolute top-2 right-2 h-5 w-5 text-white drop-shadow" />
                  </div>
                ) : (
                  <ProtectedImage src={post.image_url} bucket="posts" alt="Post" className="w-full h-full object-cover" />
                )}
                {isOwnProfile && (
                  <button onClick={() => handleDeletePost(post.id)}
                    className="absolute top-1 right-1 bg-black/60 rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Trash2 className="h-3.5 w-3.5 text-white" />
                  </button>
                )}
              </Card>
            ))}
          </div>

          {visiblePosts.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              {isPreviewing && !previewCanSeePosts
                ? "Posts and stories are only visible to friends on this profile."
                : profile.is_private && !isOwnProfile && !isFollowing
                ? "This account is private. Follow to see their photos and videos."
                : "No posts yet"}
            </div>
          )}
        </div>
      </main>

      {/* Edit Profile Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="glass">
          <DialogHeader><DialogTitle>Edit Profile</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Full Name</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Your full name" />
            </div>
            <div>
              <label className="text-sm font-medium">Bio</label>
              <Textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} placeholder="Tell us about yourself" />
            </div>
            <div>
              <label className="text-sm font-medium">Website</label>
              <Input value={editWebsite} onChange={(e) => setEditWebsite(e.target.value)} placeholder="https://yoursite.com" />
            </div>
            <Button className="w-full" disabled={saving} onClick={async () => {
              setSaving(true);
              try {
                const { error } = await supabase.from("profiles").update({
                  full_name: editName, bio: editBio, website: editWebsite
                }).eq("id", user!.id);
                if (error) throw error;
                toast.success("Profile updated!");
                setEditOpen(false);
                fetchProfile();
              } catch { toast.error("Failed to update profile"); }
              finally { setSaving(false); }
            }}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save Changes"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <PrimeAI />
      <BottomNav />
    </div>
  );
};

export default Profile;
