import { IS_PLAY } from "@/lib/play";
import { useAutoLoad } from "@/lib/lite";
import { BLUE_VIDEO_SECONDS } from "@/lib/plans";
import { deleteMyContent } from "@/lib/delete-content";
import { ProfileAura } from "@/components/AuraCard";
import { GiveAura } from "@/components/GiveAura";
import { PixelBadge } from "@/components/PixelBadge";
import { StyledName } from "@/components/StyledName";
import { ProfileRing } from "@/components/ProfileRing";
import { usePixelBadge } from "@/hooks/usePixelBadge";
import { useCallback, useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimeAI } from "@/components/PrimeAI";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AvatarUpload } from "@/components/AvatarUpload";
import { PhotoCropper } from "@/components/PhotoCropper";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SHOP_ITEMS } from "@/lib/shop";
import { db } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Images, Ban, Flag, Cake, Heart, Home, Link2, MapPin, Sparkles, Camera, Image as ImageIcon, MessageCircle, Share2, Loader2, Grid, Settings, Trash2, Play, BriefcaseBusiness, GraduationCap, Wallet } from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { ProfileTabs } from "@/components/ProfileTabs";
import { tipWithPrimePay } from "@/lib/primepay";
import { FollowListDialog } from "@/components/FollowListDialog";
import { mediaStorage } from "@/lib/media-storage";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { dateLocale, tr, trText } from "@/lib/i18n";

interface SuggestedProfile {
  id: string;
  username: string;
  avatar_url: string | null;
  is_private: boolean;
}

type FriendStatus = "self" | "none" | "incoming" | "outgoing" | "friends";
type ProfilePreview = "owner" | "public" | "friend";
type ProfileVisibility = "public" | "friends" | "only_me";
type ExperienceType = "work" | "education";

interface ProfileDetails {
  current_city: string;
  hometown: string;
  relationship_status: string;
  visibility: ProfileVisibility;
}

interface ProfileExperience {
  id: string;
  experience_type: ExperienceType;
  title: string;
  organization: string;
  description: string;
  start_date: string | null;
  end_date: string | null;
  visibility: ProfileVisibility;
}

interface ProfileRecord {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  website: string | null;
  is_deactivated?: boolean;
  is_private: boolean;
  profile_locked: boolean;
  profile_slug: string | null;
  professional_mode: boolean;
  pixel_verified: boolean;
  cover_url?: string | null;
  hobbies?: string | null;
  show_activity: boolean;
  created_at: string;
  updated_at: string;
}

interface ProfilePost {
  id: string;
  image_url: string | null;
  photos?: string[] | null;
  video_url: string | null;
  media_type: string;
  caption: string | null;
  created_at: string;
  user_id: string;
  is_pinned?: boolean;
  repost_of?: string | null;
  poll_options?: string[] | null;
}

const Profile = () => {
  const { userId: userIdParam } = useParams();
  const { user, loading: authLoading } = useAuth();
  const routeIdentifier = userIdParam && userIdParam !== "undefined" ? userIdParam : undefined;
  const navigate = useNavigate();
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [posts, setPosts] = useState<ProfilePost[]>([]);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [recentFollowers, setRecentFollowers] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followRequested, setFollowRequested] = useState(false);
  const [friendStatus, setFriendStatus] = useState<FriendStatus>("none");
  const [mutualFriends, setMutualFriends] = useState(0);
  const badge = usePixelBadge(profileId);
  const videosLoad = useAutoLoad("videos");
  const [previewMode, setPreviewMode] = useState<ProfilePreview>("owner");
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editWebsite, setEditWebsite] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editHobbies, setEditHobbies] = useState("");
  const [followListTab, setFollowListTab] = useState<"followers" | "following" | null>(null);
  const [editHometown, setEditHometown] = useState("");
  const [editRelationship, setEditRelationship] = useState("prefer_not_to_say");
  const [editDetailsVisibility, setEditDetailsVisibility] = useState<ProfileVisibility>("friends");
  const [editExperienceType, setEditExperienceType] = useState<ExperienceType>("work");
  const [editExperienceTitle, setEditExperienceTitle] = useState("");
  const [editExperienceOrganization, setEditExperienceOrganization] = useState("");
  const [editExperienceStart, setEditExperienceStart] = useState("");
  const [editExperienceEnd, setEditExperienceEnd] = useState("");
  const [editExperienceVisibility, setEditExperienceVisibility] = useState<ProfileVisibility>("friends");
  const [details, setDetails] = useState<ProfileDetails | null>(null);
  const [experiences, setExperiences] = useState<ProfileExperience[]>([]);
  const [saving, setSaving] = useState(false);
  const [suggested, setSuggested] = useState<SuggestedProfile[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followRequestIds, setFollowRequestIds] = useState<Set<string>>(new Set());

  const isOwnProfile = user?.id === profileId;
  const isPreviewing = isOwnProfile && previewMode !== "owner";

  const loadFriendship = useCallback(async () => {
    if (!user || !profileId) return;
    if (user.id === profileId) {
      setFriendStatus("self");
      setMutualFriends(0);
      return;
    }
    const [{ data: status, error: statusError }, { data: mutualCount, error: mutualError }] = await Promise.all([
      supabase.rpc("get_friend_status", { p_other_user: profileId }),
      supabase.rpc("get_mutual_friend_count", { p_other_user: profileId }),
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
  }, [user, profileId]);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

  useEffect(() => {
    const identifier = routeIdentifier || user?.id;
    if (!identifier) return;
    let active = true;
    setLoading(true);
    setProfile(null);
    setProfileId(null);
    setPosts([]);
    setFollowers(0);
    setFollowing(0);
    setRecentFollowers(0);
    setDetails(null);
    setExperiences([]);
    setIsFollowing(false);
    setFollowRequested(false);
    setFriendStatus("none");
    setMutualFriends(0);
    const loadProfile = async () => {
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identifier);
        const query = supabase.from("profiles").select("*");
        const { data, error } = await (isUuid
          ? query.eq("id", identifier).single()
          : query.eq("profile_slug", identifier.toLowerCase()).single());
        if (error) throw error;
        if (active) {
          setProfile(data);
          setProfileId(data.id);
        }
      } catch (error) {
        console.error("[profile] Could not load profile", error);
        if (active) setProfile(null);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadProfile();
    return () => { active = false; };
  }, [routeIdentifier, user?.id]);

  const fetchPosts = useCallback(async (targetId: string) => {
    try {
      const { data, error } = await db
        .from("posts")
        .select("id, image_url, photos, video_url, media_type, caption, created_at, user_id, is_pinned, repost_of, poll_options")
        .eq("user_id", targetId)
        .order("is_pinned", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      setPosts((data ?? []) as ProfilePost[]);
    } catch {
      console.error("Error fetching posts");
    }
  }, []);

  const fetchFollowStats = useCallback(async (targetId: string) => {
    try {
      const since = new Date();
      since.setDate(since.getDate() - 30);
      const [followersResult, followingResult, recentFollowersResult] = await Promise.all([
        supabase.from("follows").select("*", { count: "exact", head: true }).eq("following_id", targetId),
        supabase.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", targetId),
        supabase.from("follows").select("*", { count: "exact", head: true }).eq("following_id", targetId).gte("created_at", since.toISOString()),
      ]);
      if (followersResult.error) throw followersResult.error;
      if (followingResult.error) throw followingResult.error;
      if (recentFollowersResult.error) throw recentFollowersResult.error;
      setFollowers(followersResult.count || 0);
      setFollowing(followingResult.count || 0);
      setRecentFollowers(recentFollowersResult.count || 0);
    } catch (error) {
      console.error("[profile] Could not load follower analytics", error);
    }
  }, []);

  const checkIfFollowing = useCallback(async (targetId: string) => {
    if (!user || user.id === targetId) return;
    try {
      const { data } = await supabase.from("follows").select("*").eq("follower_id", user.id).eq("following_id", targetId).maybeSingle();
      setIsFollowing(!!data);
      if (!data) {
        const { data: request, error } = await supabase
          .from("follow_requests")
          .select("requester_id")
          .eq("requester_id", user.id)
          .eq("target_id", targetId)
          .maybeSingle();
        if (error) throw error;
        setFollowRequested(!!request);
      } else {
        setFollowRequested(false);
      }
    } catch (error) {
      console.error("[profile] Could not load follow status", error);
    }
  }, [user]);

  const handleFriendAction = async (action: "send" | "accept" | "decline" | "cancel" | "remove") => {
    if (!user || !profileId || friendStatus === "self") return;
    if (action === "remove" && !window.confirm(tr("Remove this friend?"))) return;
    try {
      if (action === "send") {
        const { data, error } = await supabase.rpc("send_friend_request", { p_target_id: profileId });
        if (error) throw error;
        if (data === "incoming") {
          setFriendStatus("incoming");
          toast.info(tr("They already sent you a request. Accept it to become friends."));
          return;
        }
        setFriendStatus(data === "friends" ? "friends" : "outgoing");
        toast.success(data === "friends" ? tr("You are already friends.") : tr("Friend request sent."));
      } else if (action === "accept" || action === "decline") {
        const { error } = await supabase.rpc("respond_to_friend_request", {
          p_sender_id: profileId,
          p_accept: action === "accept",
        });
        if (error) throw error;
        toast.success(action === "accept" ? tr("Friend request accepted.") : tr("Friend request declined."));
        await loadFriendship();
      } else if (action === "cancel") {
        const { error } = await supabase.rpc("cancel_friend_request", { p_target_id: profileId });
        if (error) throw error;
        setFriendStatus("none");
      } else {
        const { error } = await supabase.rpc("remove_friend", { p_target_id: profileId });
        if (error) throw error;
        setFriendStatus("none");
        setMutualFriends(0);
        toast.success(tr("Friend removed."));
      }
    } catch (error) {
      console.error("[profile] Could not update friendship", error);
      toast.error(tr("Could not update friend status."));
    }
  };

  const fetchSuggested = useCallback(async () => {
    if (!user) return;
    try {
      // Get who user already follows
      const { data: followData } = await supabase.from("follows").select("following_id").eq("follower_id", user.id);
      const followedIds = new Set((followData || []).map((follow) => follow.following_id));
      setFollowingIds(followedIds);

      // Get suggested people (not already followed, not self)
      const { data } = await supabase.from("profiles").select("id, username, avatar_url, is_private").neq("id", user.id).eq("is_deactivated", false).limit(20);
      const notFollowed = (data || []).filter((profileRow) => !followedIds.has(profileRow.id)).slice(0, 10);
      setSuggested(notFollowed);
      const { data: requests, error: requestsError } = await supabase
        .from("follow_requests")
        .select("target_id")
        .eq("requester_id", user.id);
      if (requestsError) throw requestsError;
      setFollowRequestIds(new Set((requests ?? []).map((request) => request.target_id)));
    } catch (error) {
      console.error("[profile] Could not load suggested profiles", error);
    }
  }, [user]);

  useEffect(() => {
    if (!profileId || !user) return;
    void fetchPosts(profileId);
    void fetchFollowStats(profileId);
    void checkIfFollowing(profileId);
    void loadFriendship();
    void fetchSuggested();
    let active = true;
    const loadProfileDetails = async () => {
      const [{ data: detail, error: detailError }, { data: experienceRows, error: experienceError }] = await Promise.all([
        supabase.from("profile_details").select("current_city, hometown, relationship_status, visibility").eq("user_id", profileId).maybeSingle(),
        supabase.from("profile_experiences").select("id, experience_type, title, organization, description, start_date, end_date, visibility").eq("user_id", profileId).order("start_date", { ascending: false }),
      ]);
      if (detailError) console.error("[profile] Could not load profile details", detailError);
      if (experienceError) console.error("[profile] Could not load profile experience", experienceError);
      if (active) {
        setDetails(detail ? { ...detail, visibility: detail.visibility as ProfileVisibility } : null);
        setExperiences((experienceRows ?? []).map((experience) => ({
          ...experience,
          experience_type: experience.experience_type as ExperienceType,
          visibility: experience.visibility as ProfileVisibility,
        })));
      }
    };
    void loadProfileDetails();
    return () => { active = false; };
  }, [profileId, user, fetchPosts, fetchFollowStats, checkIfFollowing, loadFriendship, fetchSuggested]);

  const handleFollow = async () => {
    if (!user || !profileId) return;
    try {
      if (isFollowing) {
        const { error } = await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", profileId);
        if (error) throw error;
        setIsFollowing(false);
        setFollowers((prev) => prev - 1);
        toast.success(tr("Unfollowed"));
      } else if (followRequested) {
        const { error } = await supabase.from("follow_requests").delete().eq("requester_id", user.id).eq("target_id", profileId);
        if (error) throw error;
        setFollowRequested(false);
        toast.success(tr("Follow request cancelled"));
      } else {
        const { data, error } = await supabase.rpc("request_to_follow", { p_target_id: profileId });
        if (error) throw error;
        if (data === "requested") {
          setFollowRequested(true);
          toast.success(tr("Follow request sent"));
        } else {
          setIsFollowing(true);
          setFollowers((prev) => prev + 1);
          toast.success(tr("Following"));
        }
      }
    } catch {
      toast.error(tr("Could not update follow status"));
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
      toast.error(tr("Failed"));
    }
  };

  const handleProfessionalMode = async (enabled: boolean) => {
    try {
      const { error } = await supabase.rpc("set_professional_mode", { p_enabled: enabled });
      if (error) throw error;
      setProfile({ ...profile, professional_mode: enabled });
      toast.success(enabled ? tr("Professional Mode enabled.") : tr("Professional Mode disabled."));
    } catch (error) {
      console.error("[profile] Could not change Professional Mode", error);
      const message = typeof error === "object" && error !== null && "message" in error
        ? String(error.message)
        : tr("Could not update Professional Mode.");
      toast.error(message);
    }
  };

  const handleDeleteExperience = async (experienceId: string) => {
    const { error } = await supabase.from("profile_experiences").delete().eq("id", experienceId);
    if (error) {
      console.error("[profile] Could not delete experience", error);
      toast.error(tr("Could not remove this profile detail."));
      return;
    }
    setExperiences((current) => current.filter((experience) => experience.id !== experienceId));
  };

  const handleDeletePost = async (postId: string) => {
    if (!user || !isOwnProfile) return;
    try {
      await deleteMyContent("post", postId);
      toast.success(tr("Post deleted"));
      setPosts(prev => prev.filter(p => p.id !== postId));
    } catch {
      toast.error(tr("Failed to delete post"));
    }
  };

  const handleCoverChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !profile || !user) return;
    if (!file.type.startsWith("image/")) return void toast.error(tr("Choose an image."));
    if (file.size > 20 * 1024 * 1024) return void toast.error(tr("Cover photo must be under 20MB."));
    setCoverFile(file);
  };

  /** Uploads the part of the photo chosen in the cropper. */
  const uploadCover = async (blob: Blob) => {
    if (!profile || !user) return;
    setUploadingCover(true);
    try {
      const path = `${user.id}/cover-${crypto.randomUUID()}.jpg`;
      const { error: upErr } = await mediaStorage.from("avatars").upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      const url = mediaStorage.from("avatars").getPublicUrl(path).data.publicUrl;
      const { error } = await supabase.from("profiles").update({ cover_url: url } as never).eq("id", profile.id);
      if (error) throw error;
      setProfile({ ...profile, cover_url: url });
      setCoverFile(null);
      toast.success(tr("Cover photo updated"));
    } catch (error) {
      console.error("[profile] cover upload failed", error);
      throw new Error(tr("Could not update the cover photo."));
    } finally {
      setUploadingCover(false);
    }
  };

  const shareProfile = async () => {
    if (!profile) return;
    const url = `${window.location.origin}${import.meta.env.BASE_URL}profile/${profile.profile_slug || profile.id}`;
    try {
      if (navigator.share) await navigator.share({ title: tr("{username} on PIXEL", { username: profile.username }), url });
      else { await navigator.clipboard.writeText(url); toast.success(tr("Profile link copied")); }
    } catch { /* cancelled */ }
  };

  const handleBlock = async () => {
    if (!user || !profile || !window.confirm(tr("Block {username}?", { username: profile.username }))) return;
    const { error } = await supabase.from("blocked_users").insert({ blocker_id: user.id, blocked_id: profile.id });
    if (error) toast.error(tr("Could not block this person.")); else { toast.success(tr("Blocked")); navigate("/home"); }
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
          <p className="text-muted-foreground">{tr("Profile not found")}</p>
        </div>
      </div>
    );
  }

  if (profile.is_deactivated && !isOwnProfile) {
    return (
      <div className="min-h-screen">
        <Header />
        <p className="py-20 text-center text-muted-foreground">{tr("This account isn't available right now.")}</p>
        <BottomNav />
      </div>
    );
  }

  const previewCanSeePosts = !isPreviewing
    || previewMode === "friend"
    || (!profile.is_private && !profile.profile_locked);
  const visiblePosts = previewCanSeePosts ? posts : [];
  const canPreviewField = (visibility: ProfileVisibility) => !isPreviewing
    || (previewMode === "friend" && visibility !== "only_me")
    || (previewMode === "public" && !profile.is_private && !profile.profile_locked && visibility === "public");
  const visibleExperiences = experiences.filter((experience) => canPreviewField(experience.visibility));
  const visibleDetails = details && canPreviewField(details.visibility) ? details : null;

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-4xl">
        <div className="relative -mx-4 -mt-8 h-72 overflow-hidden sm:mx-0 sm:mt-0 sm:h-80 sm:rounded-2xl">
          {badge?.cover_video && videosLoad ? (
            <video src={badge.cover_video} autoPlay muted loop playsInline preload="auto" aria-hidden="true"
              onTimeUpdate={(event) => { if (event.currentTarget.currentTime >= BLUE_VIDEO_SECONDS) event.currentTarget.currentTime = 0; }}
              className="h-full w-full object-cover [mask-image:linear-gradient(to_bottom,black_40%,transparent_100%)]" />
          ) : profile.cover_url ? (
            <img src={profile.cover_url} alt="" className="h-full w-full object-cover [mask-image:linear-gradient(to_bottom,black_40%,transparent_100%)]" />
          ) : badge?.sky && SHOP_ITEMS[badge.sky] ? (
            <div className={`shop-sky ${badge.sky} h-full w-full [mask-image:linear-gradient(to_bottom,black_40%,transparent_100%)]`} />
          ) : badge?.plan === "eclipse" || badge?.blue ? (
            <div className="living-sky h-full w-full [mask-image:linear-gradient(to_bottom,black_40%,transparent_100%)]" style={badge.accent ? { ["--ring-colour" as string]: badge.accent } : undefined} />
          ) : (
            <div className="h-full w-full opacity-80 [mask-image:linear-gradient(to_bottom,black_30%,transparent_100%)]" style={{ background: `linear-gradient(135deg, ${badge?.accent || "hsl(var(--primary))"}, hsl(var(--accent)) 60%, hsl(25 95% 53%))` }} />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-background" />
          {isOwnProfile && !isPreviewing && (
            <label className="absolute end-3 top-3 z-20 flex cursor-pointer items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-black/70">
              <Camera className="h-3.5 w-3.5" /> {uploadingCover ? tr("Uploading…") : profile.cover_url ? tr("Change cover") : tr("Add cover")}
              <input type="file" accept="image/*" className="hidden" disabled={uploadingCover} onChange={handleCoverChange} />
            </label>
          )}
          <div className="absolute inset-x-0 top-8 z-10 flex justify-center sm:top-10">
            <ProfileRing accent={badge?.accent} effect={badge?.effect}>
            {isOwnProfile ? (
              <AvatarUpload userId={profileId!} currentAvatarUrl={profile.avatar_url} username={profile.username} onUploadComplete={() => {
                void supabase.from("profiles").select("*").eq("id", profileId).single().then(({ data, error }) => {
                  if (error) {
                    console.error("[profile] Could not refresh avatar", error);
                    toast.error(tr("Avatar updated, but the profile could not be refreshed."));
                  } else {
                    setProfile(data);
                  }
                });
              }} />
            ) : (
              <Avatar className="h-24 w-24 sm:h-32 sm:w-32">
                <AvatarImage src={profile.avatar_url} />
                <AvatarFallback className="text-3xl">{profile.username.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
            )}
            </ProfileRing>
          </div>
          <div className="absolute inset-x-0 bottom-3 z-10 mx-auto grid max-w-sm grid-cols-3 gap-2 px-4 text-center">
            {([["posts", visiblePosts.length, tr("Posts")], ["followers", followers, tr("Followers")], ["following", following, tr("Following##count")]] as const).map(([key, n, label]) => (
              <button key={key} type="button" onClick={() => key === "posts" ? document.getElementById("profile-tabs")?.scrollIntoView({ behavior: "smooth" }) : setFollowListTab(key)}
                className="rounded-xl bg-black/45 py-2 text-white backdrop-blur transition hover:bg-black/60">
                <span className="block text-lg font-bold leading-tight">{n}</span>
                <span className="block text-[11px] opacity-90">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="relative z-10 mb-8 px-1 text-center">
          <h1 className="mt-3 flex items-center justify-center gap-1.5 text-xl font-bold sm:text-2xl">
            <StyledName userId={profile.id} name={profile.full_name || profile.username} />
            <PixelBadge userId={profile.id} className="h-5 w-5" />
            {profile.professional_mode && <span className="rounded-full border px-2 py-0.5 text-xs font-medium">{tr("Creator")}</span>}
          </h1>
          {badge?.title && SHOP_ITEMS[badge.title] && <p className="text-sm font-medium text-amber-200">{SHOP_ITEMS[badge.title].name}</p>}
          <p className="text-sm text-muted-foreground">&lrm;@{profile.username}{!isOwnProfile && mutualFriends > 0 ? tr(" · {mutualFriends} mutual friends", { mutualFriends }) : ""}</p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {isOwnProfile ? (
              <>
                {!isPreviewing && <Button size="sm" onClick={() => {
                  setEditName(profile.full_name || "");
                  setEditBio(profile.bio || "");
                  setEditWebsite(profile.website || "");
                  setEditSlug(profile.profile_slug || "");
                  setEditCity(details?.current_city || "");
                  setEditHometown(details?.hometown || "");
                  setEditHobbies(profile.hobbies || "");
                  setEditRelationship(details?.relationship_status || "prefer_not_to_say");
                  setEditDetailsVisibility((details?.visibility as ProfileVisibility) || "friends");
                  setEditOpen(true);
                }}>
                  <Settings className="h-4 w-4 me-2" /> {tr("Edit Profile")}
                </Button>}
                <Button variant="outline" size="sm" onClick={() => void shareProfile()}><Share2 className="me-1 h-4 w-4" />{tr("Share")}</Button>
                <label className="flex items-center gap-2 text-xs">
                  <span>{tr("View as")}</span>
                  <select
                    className="h-8 rounded-md border border-input bg-background px-2"
                    value={previewMode}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === "owner" || value === "public" || value === "friend") setPreviewMode(value);
                    }}
                    aria-label={tr("Profile preview audience")}
                  >
                    <option value="owner">{tr("Me")}</option>
                    <option value="public">{tr("Public")}</option>
                    <option value="friend">{tr("Friend")}</option>
                  </select>
                </label>
              </>
            ) : (
              <>
                <Button onClick={() => void handleFollow()} variant={isFollowing || followRequested ? "outline" : "default"}
                  className={!isFollowing && !followRequested ? "bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] hover:opacity-90" : ""}>
                  {isFollowing ? tr("Following") : followRequested ? tr("Requested") : tr("Follow")}
                </Button>
                {friendStatus === "none" && <Button variant="outline" onClick={() => void handleFriendAction("send")}>{tr("Add Friend")}</Button>}
                {friendStatus === "outgoing" && <Button variant="outline" onClick={() => void handleFriendAction("cancel")}>{tr("Cancel Request")}</Button>}
                {friendStatus === "incoming" && <>
                  <Button onClick={() => void handleFriendAction("accept")}>{tr("Accept Request")}</Button>
                  <Button variant="outline" onClick={() => void handleFriendAction("decline")}>{tr("Decline")}</Button>
                </>}
                {friendStatus === "friends" && <Button variant="outline" onClick={() => void handleFriendAction("remove")}>{tr("Friends · Remove")}</Button>}
                <Button variant="outline" onClick={() => navigate(`/messages?with=${profile.id}`)}><MessageCircle className="me-1 h-4 w-4" />{tr("Message")}</Button>
                <GiveAura userId={profile.id} username={profile.username} />
                {!IS_PLAY && <Button variant="outline" onClick={() => void tipWithPrimePay(profile.id)}><Wallet className="me-1 h-4 w-4" />{tr("Tip")}</Button>}
                <Button variant="outline" size="icon" aria-label={tr("Share profile")} onClick={() => void shareProfile()}><Share2 className="h-4 w-4" /></Button>
                <Button variant="outline" size="icon" aria-label={tr("Block")} title={tr("Block")} onClick={() => void handleBlock()}><Ban className="h-4 w-4" /></Button>
                <ReportButton type="profile" id={profile.id} ownerId={profile.id} className={buttonVariants({ variant: "outline", size: "icon" })}><Flag className="h-4 w-4" /></ReportButton>
              </>
            )}
          </div>

          <ProfileAura userId={profile.id} />
          {profile.bio && <p className="mx-auto mt-4 max-w-md text-sm">{profile.bio}</p>}
          {profile.website && (
            <a href={profile.website} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <Link2 className="h-3.5 w-3.5" />{profile.website.replace(/^https?:\/\//, "")}
            </a>
          )}
          <div className="mx-auto mt-3 flex max-w-md flex-wrap justify-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
            {visibleExperiences.filter((e) => e.experience_type === "work").slice(0, 1).map((e) => <span key={e.id} className="flex items-center gap-1"><BriefcaseBusiness className="h-4 w-4" />{e.title} · {e.organization}</span>)}
            {visibleExperiences.filter((e) => e.experience_type === "education").slice(0, 1).map((e) => <span key={e.id} className="flex items-center gap-1"><GraduationCap className="h-4 w-4" />{e.organization}</span>)}
            {visibleDetails?.current_city && <span className="flex items-center gap-1"><Home className="h-4 w-4" />{tr("Lives in {current_city}", { current_city: visibleDetails.current_city })}</span>}
            {visibleDetails?.hometown && <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{tr("From {hometown}", { hometown: visibleDetails.hometown })}</span>}
            {profile.hobbies && <span className="flex items-center gap-1"><Sparkles className="h-4 w-4" />{profile.hobbies}</span>}
            {visibleDetails && visibleDetails.relationship_status !== "prefer_not_to_say" && <span className="flex items-center gap-1 capitalize"><Heart className="h-4 w-4" />{visibleDetails.relationship_status.replace(/_/g, " ")}</span>}
            <span className="flex items-center gap-1"><Cake className="h-4 w-4" />{tr("Joined {value}", { value: new Date(profile.created_at).toLocaleDateString(dateLocale, { month: "short", year: "numeric" }) })}</span>
          </div>
          {profile.profile_slug && <p className="mt-2 text-xs text-muted-foreground">{`pixel/profile/${profile.profile_slug}`}</p>}
        </div>

        {isOwnProfile && (
          <Card className="mb-6 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">{tr("Professional Mode")}</h2>
                <p className="text-sm text-muted-foreground">
                  {profile.is_private && !profile.professional_mode ? tr("Keep your friends while allowing people to follow your public creator profile. Switch your account to public before enabling.") : tr("Keep your friends while allowing people to follow your public creator profile.")}
                </p>
              </div>
              <Button
                variant={profile.professional_mode ? "outline" : "default"}
                disabled={profile.is_private && !profile.professional_mode}
                onClick={() => void handleProfessionalMode(!profile.professional_mode)}
              >
                {profile.professional_mode ? tr("Turn off") : tr("Turn on")}
              </Button>
            </div>
          </Card>
        )}
        {isOwnProfile && profile.professional_mode && (
          <Card className="mb-6 p-4">
            <h2 className="font-semibold">{tr("Creator analytics")}</h2>
            <div className="mt-2 flex flex-wrap gap-6 text-sm">
              <p><span className="font-semibold">{followers}</span> {tr("total followers")}</p>
              <p><span className="font-semibold">+{recentFollowers}</span> {tr("followers in the last 30 days")}</p>
              <p><span className="font-semibold">{posts.length}</span> {tr("published posts")}</p>
            </div>
          </Card>
        )}

        {/* Suggested People Bar */}
        {!isPreviewing && suggested.length > 0 && (
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-3 text-muted-foreground">{tr("Suggested for you")}</h3>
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
                    {followingIds.has(s.id) ? tr("Following") : followRequestIds.has(s.id) ? tr("Requested") : tr("Follow")}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <ProfileTabs
          profileId={profile.id}
          canSee={previewCanSeePosts}
          bio={profile.bio}
          website={profile.website}
          joined={profile.created_at}
          followers={followers}
          following={following}
          details={visibleDetails}
          experiences={visibleExperiences}
          posts={visiblePosts}
        >
          {isOwnProfile && !isPreviewing && (
            <Card className="flex items-center gap-3 p-3">
              <Avatar className="h-10 w-10"><AvatarImage src={profile.avatar_url ?? undefined} /><AvatarFallback>{profile.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
              <Link to="/create" className="flex-1 rounded-full bg-muted px-4 py-2.5 text-sm text-muted-foreground">{tr("What's on your mind?")}</Link>
              <Link to="/create" aria-label={tr("Add photo")} className="text-primary"><ImageIcon className="h-6 w-6" /></Link>
            </Card>
          )}
        <div>
          <div className="flex items-center justify-center gap-2 mb-6 text-sm font-semibold">
            <Grid className="h-4 w-4" /> {tr("POSTS")}
            <span className="text-muted-foreground">·</span>
            <Link to={`/albums/${profile.id}`} className="font-normal text-sky-300 hover:underline">{tr("Photo albums")}</Link>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {visiblePosts.map((post) => (
              <Card key={post.id} className="aspect-square overflow-hidden cursor-pointer hover:opacity-90 transition-opacity relative group">
                {post.media_type === "video" && post.video_url ? (
                  <div className="relative w-full h-full">
                    <ProtectedVideo src={post.video_url} bucket="posts" className="w-full h-full object-cover" muted />
                    <Play className="absolute top-2 end-2 h-5 w-5 text-white drop-shadow" />
                  </div>
                ) : post.image_url ? (
                  <>
                    <ProtectedImage src={post.image_url} bucket="posts" alt={tr("Post")} className="w-full h-full object-cover" />
                    {post.photos && post.photos.length > 1 && <Images aria-label={tr("{count} photos", { count: post.photos.length })} className="absolute top-2 end-2 h-5 w-5 text-white drop-shadow" />}
                  </>
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-fuchsia-900/40 to-zinc-900 p-2 text-center text-xs">
                    <span className="line-clamp-5">{post.repost_of ? tr("🔁 Reposted") : post.poll_options ? "📊 " : ""}{post.caption}</span>
                  </div>
                )}
                <Link to={`/post/${post.id}`} aria-label={tr("Open post")} className="absolute inset-0" />
                {post.is_pinned && <span className="absolute start-1 top-1 rounded bg-black/60 px-1 text-[10px]">{tr("📌 Pinned")}</span>}
                {isOwnProfile && (
                  <button onClick={() => handleDeletePost(post.id)}
                    className="absolute top-1 end-1 bg-black/60 rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Trash2 className="h-3.5 w-3.5 text-white" />
                  </button>
                )}
              </Card>
            ))}
          </div>

          {visiblePosts.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              {isPreviewing && !previewCanSeePosts
                ? tr("Posts and stories are only visible to friends on this profile.")
                : profile.is_private && !isOwnProfile && !isFollowing
                ? tr("This account is private. Follow to see their photos and videos.")
                : tr("No posts yet")}
            </div>
          )}
        </div>
        </ProfileTabs>
      </main>
      <FollowListDialog profileId={profile.id} tab={followListTab} onClose={() => setFollowListTab(null)} />

      {/* Edit Profile Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="glass max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("Edit Profile")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">{tr("Full Name")}</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder={tr("Your full name")} />
            </div>
            <div>
              <label className="text-sm font-medium">{tr("Bio")}</label>
              <Textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} placeholder={tr("Tell us about yourself")} />
            </div>
            <div>
              <label className="text-sm font-medium">{tr("Hobbies & interests")}</label>
              <Input value={editHobbies} onChange={(e) => setEditHobbies(e.target.value)} placeholder={tr("Football, music, travel")} maxLength={120} />
            </div>
            <div>
              <label className="text-sm font-medium">{tr("Website")}</label>
              <Input value={editWebsite} onChange={(e) => setEditWebsite(e.target.value)} placeholder={null} />
            </div>
            <div>
              <label className="text-sm font-medium">{tr("Profile URL")}</label>
              <Input value={editSlug} onChange={(e) => setEditSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} placeholder={null} maxLength={30} />
              <p className="text-xs text-muted-foreground mt-1">{tr("3–30 lowercase letters, numbers, or hyphens. Leave blank to use your account ID.")}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm font-medium">{tr("Current city")}</label>
                <Input value={editCity} onChange={(e) => setEditCity(e.target.value)} maxLength={100} />
              </div>
              <div>
                <label className="text-sm font-medium">{tr("Hometown")}</label>
                <Input value={editHometown} onChange={(e) => setEditHometown(e.target.value)} maxLength={100} />
              </div>
            </div>
            <div>
              <label className="text-sm font-medium">{tr("Relationship status")}</label>
              <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={editRelationship} onChange={(e) => setEditRelationship(e.target.value)}>
                <option value="prefer_not_to_say">{tr("Prefer not to say")}</option>
                <option value="single">{tr("Single")}</option>
                <option value="in_relationship">{tr("In a relationship")}</option>
                <option value="engaged">{tr("Engaged")}</option>
                <option value="married">{tr("Married")}</option>
                <option value="partnered">{tr("Partnered")}</option>
                <option value="complicated">{tr("It’s complicated")}</option>
                <option value="separated">{tr("Separated")}</option>
                <option value="widowed">{tr("Widowed")}</option>
              </select>
            </div>
            <div>
              <label className="text-sm font-medium">{tr("Details audience")}</label>
              <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={editDetailsVisibility} onChange={(e) => setEditDetailsVisibility(e.target.value as ProfileVisibility)}>
                <option value="public">{tr("Public")}</option>
                <option value="friends">{tr("Friends")}</option>
                <option value="only_me">{tr("Only me")}</option>
              </select>
            </div>
            <div className="border-t pt-4 space-y-3">
              <h3 className="font-medium">{tr("Add work or education")}</h3>
              <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={editExperienceType} onChange={(e) => setEditExperienceType(e.target.value as ExperienceType)}>
                <option value="work">{tr("Work")}</option>
                <option value="education">{tr("Education")}</option>
              </select>
              <Input value={editExperienceTitle} onChange={(e) => setEditExperienceTitle(e.target.value)} placeholder={editExperienceType === "work" ? tr("Job title") : tr("Degree or program")} maxLength={100} />
              <Input value={editExperienceOrganization} onChange={(e) => setEditExperienceOrganization(e.target.value)} placeholder={editExperienceType === "work" ? tr("Company") : tr("School")} maxLength={120} />
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-xs text-muted-foreground">{tr("Start")}</label><Input type="month" value={editExperienceStart} onChange={(e) => setEditExperienceStart(e.target.value)} /></div>
                <div><label className="text-xs text-muted-foreground">{tr("End (optional)")}</label><Input type="month" value={editExperienceEnd} onChange={(e) => setEditExperienceEnd(e.target.value)} /></div>
              </div>
              <div>
                <label className="text-sm font-medium">{tr("Experience audience")}</label>
                <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={editExperienceVisibility} onChange={(e) => setEditExperienceVisibility(e.target.value as ProfileVisibility)}>
                  <option value="public">{tr("Public")}</option>
                  <option value="friends">{tr("Friends")}</option>
                  <option value="only_me">{tr("Only me")}</option>
                </select>
              </div>
            </div>
            <Button className="w-full" disabled={saving} onClick={async () => {
              const normalizedSlug = editSlug.trim().toLowerCase();
              if (normalizedSlug && !/^[a-z0-9][a-z0-9-]{2,29}$/.test(normalizedSlug)) {
                toast.error(tr("Profile URL must be 3–30 characters and start with a letter or number."));
                return;
              }
              const experienceTitle = editExperienceTitle.trim();
              const experienceOrganization = editExperienceOrganization.trim();
              if (Boolean(experienceTitle) !== Boolean(experienceOrganization)) {
                toast.error(tr("Enter both a title and an organization, or leave both blank."));
                return;
              }
              if (editExperienceStart && editExperienceEnd && editExperienceEnd < editExperienceStart) {
                toast.error(tr("Experience end date must be after its start date."));
                return;
              }
              setSaving(true);
              try {
                const { data: createdExperienceId, error } = await supabase.rpc("save_profile_identity", {
                  p_profile_slug: normalizedSlug,
                  p_full_name: editName,
                  p_bio: editBio,
                  p_website: editWebsite,
                  p_current_city: editCity.trim(),
                  p_hometown: editHometown.trim(),
                  p_relationship_status: editRelationship,
                  p_details_visibility: editDetailsVisibility,
                  p_experience_type: editExperienceType,
                  p_experience_title: experienceTitle,
                  p_experience_organization: experienceOrganization,
                  p_experience_start: editExperienceStart ? `${editExperienceStart}-01` : null,
                  p_experience_end: editExperienceEnd ? `${editExperienceEnd}-01` : null,
                  p_experience_visibility: editExperienceVisibility,
                });
                if (error) throw error;
                await supabase.from("profiles").update({ hobbies: editHobbies.trim() || null } as never).eq("id", profile.id);
                setDetails({
                  current_city: editCity.trim(),
                  hometown: editHometown.trim(),
                  relationship_status: editRelationship,
                  visibility: editDetailsVisibility,
                });
                setProfile({
                  ...profile,
                  full_name: editName,
                  bio: editBio,
                  website: editWebsite,
                  hobbies: editHobbies.trim() || null,
                  profile_slug: normalizedSlug || null,
                });
                if (createdExperienceId) {
                  setExperiences((current) => [...current, {
                    id: createdExperienceId,
                    experience_type: editExperienceType,
                    title: experienceTitle,
                    organization: experienceOrganization,
                    description: "",
                    start_date: editExperienceStart ? `${editExperienceStart}-01` : null,
                    end_date: editExperienceEnd ? `${editExperienceEnd}-01` : null,
                    visibility: editExperienceVisibility,
                  }]);
                }
                toast.success(tr("Profile updated!"));
                setEditOpen(false);
                navigate(`/profile/${normalizedSlug || user!.id}`, { replace: true });
              } catch (error) {
                console.error("[profile] Could not save profile", error);
                toast.error(error instanceof Error ? trText(error.message) : tr("Failed to update profile."));
              }
              finally { setSaving(false); }
            }}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Save Changes")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <PrimeAI />
      {coverFile && (
        <PhotoCropper file={coverFile} shape="rect" aspect={2.7} outputWidth={1600} title={tr("Cover photo")}
          onDone={uploadCover} onCancel={() => setCoverFile(null)} />
      )}
      <BottomNav />
    </div>
  );
};

export default Profile;
