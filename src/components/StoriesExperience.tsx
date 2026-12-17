import { mediaStorage } from "@/lib/media-storage";
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compressVideo } from "@/lib/compress-video";
import { useSearchParams } from "react-router-dom";
import { Archive, Heart, Loader2, Plus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { Tables } from "@/integrations/supabase/types";

type Story = Tables<"stories"> & { profile: StoryProfile | null };
type StoryProfile = Pick<Tables<"profiles">, "id" | "username" | "avatar_url">;
type StoryGroup = { userId: string; profile: StoryProfile | null; stories: Story[] };
type CloseFriendCandidate = StoryProfile & { selected: boolean };
type Highlight = Tables<"story_highlights"> & { storyIds: string[]; profile: StoryProfile | null };
type StoryReply = Tables<"story_replies"> & { profile: StoryProfile | null };
const REACTIONS = ["❤️", "😂", "😍", "😮", "👏", "🔥"];

export function StoriesExperience() {
  const { user } = useAuth();
  const [stories, setStories] = useState<Story[]>([]);
  const [archivedStories, setArchivedStories] = useState<Tables<"stories">[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [closeFriends, setCloseFriends] = useState<CloseFriendCandidate[]>([]);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<StoryGroup | null>(null);
  const [storyIndex, setStoryIndex] = useState(0);
  const [audience, setAudience] = useState<"public" | "followers" | "close_friends">("followers");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [reply, setReply] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [viewerCount, setViewerCount] = useState(0);
  const [storyReplies, setStoryReplies] = useState<StoryReply[]>([]);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [highlightPickerOpen, setHighlightPickerOpen] = useState(false);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const [ownAvatar, setOwnAvatar] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeStory = selectedGroup?.stories[storyIndex] ?? null;

  const loadStories = useCallback(async () => {
    const { data: storyRows, error: storyError } = await supabase
      .from("stories")
      .select("*")
      .eq("archived", false)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: true });
    if (storyError) throw storyError;
    const userIds = [...new Set((storyRows ?? []).map((story) => story.user_id))];
    const { data: profiles, error: profilesError } = userIds.length
      ? await supabase.from("profiles").select("id, username, avatar_url").in("id", userIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const profileMap = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    setStories((storyRows ?? []).map((story) => ({ ...story, profile: profileMap.get(story.user_id) ?? null })));

    if (!user) {
      setHighlights([]);
      return;
    }
    const { data: highlightRows, error: highlightsError } = await supabase
      .from("story_highlights")
      .select("*")
      .order("created_at", { ascending: false });
    if (highlightsError) throw highlightsError;
    const highlightIds = (highlightRows ?? []).map((highlight) => highlight.id);
    const { data: items, error: itemsError } = highlightIds.length
      ? await supabase.from("story_highlight_items").select("highlight_id, story_id, position").in("highlight_id", highlightIds).order("position")
      : { data: [], error: null };
    if (itemsError) throw itemsError;
    const storyIdsByHighlight = new Map<string, string[]>();
    for (const item of items ?? []) {
      storyIdsByHighlight.set(item.highlight_id, [...(storyIdsByHighlight.get(item.highlight_id) ?? []), item.story_id]);
    }
    const highlightProfileIds = [...new Set((highlightRows ?? []).map((highlight) => highlight.owner_id))];
    const { data: highlightProfiles, error: highlightProfilesError } = highlightProfileIds.length
      ? await supabase.from("profiles").select("id, username, avatar_url").in("id", highlightProfileIds)
      : { data: [], error: null };
    if (highlightProfilesError) throw highlightProfilesError;
    const highlightProfileMap = new Map((highlightProfiles ?? []).map((profile) => [profile.id, profile]));
    setHighlights((highlightRows ?? []).map((highlight) => ({
      ...highlight,
      storyIds: storyIdsByHighlight.get(highlight.id) ?? [],
      profile: highlightProfileMap.get(highlight.owner_id) ?? null,
    })));
  }, [user]);

  useEffect(() => {
    let active = true;
    void loadStories().catch((error: unknown) => {
      console.error("[stories] Could not load stories", error);
      if (active) toast.error("Could not load stories.");
    });
    const channel = supabase
      .channel("pixel-stories")
      .on("postgres_changes", { event: "*", schema: "pixel", table: "stories" }, () => {
        void loadStories().catch((error: unknown) => console.error("[stories] Refresh failed", error));
      })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [loadStories]);

  const storyGroups = useMemo(() => {
    const groups = new Map<string, StoryGroup>();
    for (const story of stories) {
      const group = groups.get(story.user_id) ?? {
        userId: story.user_id,
        profile: story.profile,
        stories: [],
      };
      group.stories.push(story);
      groups.set(story.user_id, group);
    }
    return [...groups.values()];
  }, [stories]);

  const ownGroup = storyGroups.find((group) => group.userId === user?.id) ?? null;
  const orderedGroups = useMemo(
    () => ownGroup ? [ownGroup, ...storyGroups.filter((group) => group !== ownGroup)] : storyGroups,
    [ownGroup, storyGroups],
  );

  useEffect(() => {
    if (!user) {
      setOwnAvatar(null);
      return;
    }
    let active = true;
    void supabase.from("profiles").select("avatar_url").eq("id", user.id).maybeSingle().then(({ data, error }) => {
      if (error) console.error("[stories] Could not load your avatar", error);
      else if (active) setOwnAvatar(data?.avatar_url ?? null);
    });
    return () => { active = false; };
  }, [user]);

  const openGroup = (group: StoryGroup, index = 0) => {
    setSelectedGroup(group);
    setStoryIndex(index);
    setReply("");
    setViewerCount(0);
  };

  const closeViewer = () => {
    setSelectedGroup(null);
    setReply("");
  };

  const goNext = useCallback(() => {
    if (!selectedGroup) return;
    if (storyIndex < selectedGroup.stories.length - 1) {
      setStoryIndex((index) => index + 1);
      setReply("");
      return;
    }
    const groupIndex = storyGroups.findIndex((group) => group.userId === selectedGroup.userId);
    const nextGroup = storyGroups[groupIndex + 1];
    if (nextGroup) openGroup(nextGroup);
    else closeViewer();
  }, [selectedGroup, storyIndex, storyGroups]);

  const goPrevious = useCallback(() => {
    if (!selectedGroup) return;
    if (storyIndex > 0) {
      setStoryIndex((index) => index - 1);
      setReply("");
      return;
    }
    const groupIndex = storyGroups.findIndex((group) => group.userId === selectedGroup.userId);
    const previousGroup = storyGroups[groupIndex - 1];
    if (previousGroup) openGroup(previousGroup, previousGroup.stories.length - 1);
  }, [selectedGroup, storyIndex, storyGroups]);

  useEffect(() => {
    if (!activeStory) return;
    const timer = activeStory.media_type === "video" ? null : window.setTimeout(goNext, 6000);
    if (user && activeStory.user_id !== user.id) {
      void supabase.from("story_views")
        .upsert({ story_id: activeStory.id, viewer_id: user.id }, { onConflict: "story_id,viewer_id", ignoreDuplicates: true })
        .then(({ error }) => {
          if (error) console.error("[stories] Could not record view", error);
        });
    }
    if (user && activeStory.user_id === user.id) {
      void supabase.from("story_views")
        .select("viewer_id", { count: "exact", head: true })
        .eq("story_id", activeStory.id)
        .then(({ count, error }) => {
          if (error) console.error("[stories] Could not load viewer count", error);
          else setViewerCount(count ?? 0);
        });
    }
    return () => { if (timer) window.clearTimeout(timer); };
  }, [activeStory, user, goNext]);

  const loadCloseFriends = async () => {
    if (!user) return;
    const [{ data: follows, error: followsError }, { data: savedFriends, error: friendsError }] = await Promise.all([
      supabase.from("follows").select("following_id").eq("follower_id", user.id),
      supabase.from("close_friends").select("friend_id").eq("owner_id", user.id),
    ]);
    if (followsError) throw followsError;
    if (friendsError) throw friendsError;
    const ids = (follows ?? []).map((follow) => follow.following_id);
    const { data: profiles, error: profilesError } = ids.length
      ? await supabase.from("profiles").select("id, username, avatar_url").in("id", ids)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const selected = new Set((savedFriends ?? []).map((friend) => friend.friend_id));
    setCloseFriends((profiles ?? []).map((profile) => ({ ...profile, selected: selected.has(profile.id) })));
    setCloseFriendsOpen(true);
  };

  const toggleCloseFriend = async (friend: CloseFriendCandidate) => {
    if (!user) return;
    const result = friend.selected
      ? await supabase.from("close_friends").delete().eq("owner_id", user.id).eq("friend_id", friend.id)
      : await supabase.from("close_friends").insert({ owner_id: user.id, friend_id: friend.id });
    if (result.error) {
      console.error("[stories] Could not update Close Friends", result.error);
      toast.error("Could not update Close Friends.");
      return;
    }
    setCloseFriends((current) => current.map((candidate) =>
      candidate.id === friend.id ? { ...candidate, selected: !friend.selected } : candidate
    ));
  };

  const handleFilesSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    if (files.some((file) => !file.type.startsWith("image/") && !["video/mp4", "video/quicktime", "video/webm"].includes(file.type))) {
      toast.error("Choose images or MP4, MOV, or WebM videos.");
      return;
    }
    if (files.some((file) => file.size > (file.type.startsWith("video/") ? 50 : 10) * 1024 * 1024)) {
      toast.error("Images must be at most 10MB and videos at most 50MB.");
      return;
    }
    setSelectedFiles(files);
  };

  const publishStories = async () => {
    if (!user || !selectedFiles.length || uploading) return;
    setUploading(true);
    const uploadedPaths: string[] = [];
    try {
      const rows = [];
      for (const file of selectedFiles) {
        const isVideo = file.type.startsWith("video/");
        const video = isVideo ? await compressVideo(file) : null;
        const extension = video?.ext ?? (file.name.split(".").pop()?.toLowerCase() || "jpg");
        const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await mediaStorage.from("posts").upload(path, video?.file ?? file, { contentType: video?.contentType ?? file.type });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        const { data } = mediaStorage.from("posts").getPublicUrl(path);
        rows.push({
          user_id: user.id,
          image_url: data.publicUrl,
          video_url: file.type.startsWith("video/") ? data.publicUrl : null,
          media_type: file.type.startsWith("video/") ? "video" : "image",
          audience,
        });
      }
      const { error: insertError } = await supabase.from("stories").insert(rows);
      if (insertError) throw insertError;
      setSelectedFiles([]);
      toast.success(`${rows.length} ${rows.length === 1 ? "story" : "stories"} shared`);
      await loadStories();
    } catch (error) {
      if (uploadedPaths.length) {
        const { error: cleanupError } = await mediaStorage.from("posts").remove(uploadedPaths);
        if (cleanupError) console.error("[stories] Could not clean up failed uploads", cleanupError);
      }
      console.error("[stories] Could not publish stories", error);
      toast.error(error instanceof Error ? error.message : "Could not publish stories.");
    } finally {
      setUploading(false);
    }
  };

  const sendReply = async (event: FormEvent) => {
    event.preventDefault();
    const content = reply.trim();
    if (!user || !activeStory || !content || sendingReply) return;
    setSendingReply(true);
    const { error } = await supabase.from("story_replies").insert({
      story_id: activeStory.id,
      sender_id: user.id,
      content,
    });
    setSendingReply(false);
    if (error) {
      console.error("[stories] Could not send story reply", error);
      toast.error("Could not send reply.");
      return;
    }
    setReply("");
    toast.success("Reply sent");
    const { error: notificationError } = await supabase.from("notifications").insert({
      user_id: activeStory.user_id,
      from_user_id: user.id,
      type: "story_reply",
      title: "New story reply",
      body: content.slice(0, 100),
    });
    if (notificationError) console.error("[stories] Could not notify story owner", notificationError);
  };

  const sendReaction = async (emoji: string) => {
    if (!user || !activeStory || activeStory.user_id === user.id) return;
    const { error } = await supabase.from("story_reactions").upsert(
      { story_id: activeStory.id, user_id: user.id, emoji },
      { onConflict: "story_id,user_id" },
    );
    if (error) {
      console.error("[stories] Could not send reaction", error);
      toast.error("Could not send reaction.");
      return;
    }
    toast.success("Reaction sent");
    const { error: notificationError } = await supabase.from("notifications").insert({
      user_id: activeStory.user_id,
      from_user_id: user.id,
      type: "story_reaction",
      title: "New story reaction",
      body: emoji,
    });
    if (notificationError) console.error("[stories] Could not notify story owner", notificationError);
  };

  const archiveStory = async () => {
    if (!user || !activeStory || activeStory.user_id !== user.id) return;
    const { error } = await supabase.from("stories").update({ archived: true }).eq("id", activeStory.id);
    if (error) {
      console.error("[stories] Could not archive story", error);
      toast.error("Could not archive story.");
      return;
    }
    toast.success("Story added to your archive");
    closeViewer();
    await loadStories();
  };

  const createHighlight = async () => {
    if (!user || !activeStory || activeStory.user_id !== user.id) return;
    const title = window.prompt("Name this highlight (up to 50 characters):")?.trim();
    if (!title) return;
    if (title.length > 50) {
      toast.error("Highlight names must be 50 characters or fewer.");
      return;
    }
    const { data: highlight, error: createError } = await supabase
      .from("story_highlights")
      .insert({ owner_id: user.id, title })
      .select("*")
      .single();
    if (createError) {
      console.error("[stories] Could not create highlight", createError);
      toast.error("Could not create highlight.");
      return;
    }
    const { error: itemError } = await supabase.from("story_highlight_items").insert({
      highlight_id: highlight.id,
      story_id: activeStory.id,
      position: 0,
    });
    if (itemError) {
      console.error("[stories] Could not add story to highlight", itemError);
      const { error: cleanupError } = await supabase.from("story_highlights").delete().eq("id", highlight.id);
      if (cleanupError) console.error("[stories] Could not clean up empty highlight", cleanupError);
      toast.error("Could not add story to highlight.");
      return;
    }
    toast.success(`Added to ${title}`);
    await loadStories();
  };

  const addStoryToHighlight = async (highlight: Highlight) => {
    if (!activeStory || !user || activeStory.user_id !== user.id) return;
    if (highlight.storyIds.includes(activeStory.id)) {
      toast.info("This story is already in that highlight.");
      return;
    }
    const { error } = await supabase.from("story_highlight_items").insert({
      highlight_id: highlight.id,
      story_id: activeStory.id,
      position: highlight.storyIds.length,
    });
    if (error) {
      console.error("[stories] Could not add to highlight", error);
      toast.error("Could not add story to highlight.");
      return;
    }
    setHighlightPickerOpen(false);
    toast.success(`Added to ${highlight.title}`);
    await loadStories();
  };

  const showArchive = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("stories")
      .select("*")
      .eq("user_id", user.id)
      .or(`archived.eq.true,expires_at.lte.${new Date().toISOString()}`)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("[stories] Could not load archive", error);
      toast.error("Could not load story archive.");
      return;
    }
    setArchivedStories(data ?? []);
    setArchiveOpen(true);
  };

  const showStoryReplies = async () => {
    if (!activeStory || activeStory.user_id !== user?.id) return;
    const { data: replies, error } = await supabase
      .from("story_replies")
      .select("*")
      .eq("story_id", activeStory.id)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("[stories] Could not load replies", error);
      toast.error("Could not load story replies.");
      return;
    }
    const senderIds = [...new Set((replies ?? []).map((item) => item.sender_id))];
    const { data: profiles, error: profilesError } = senderIds.length
      ? await supabase.from("profiles").select("id, username, avatar_url").in("id", senderIds)
      : { data: [], error: null };
    if (profilesError) {
      console.error("[stories] Could not load reply profiles", profilesError);
      toast.error("Could not load story reply profiles.");
      return;
    }
    const profileMap = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    setStoryReplies((replies ?? []).map((item) => ({ ...item, profile: profileMap.get(item.sender_id) ?? null })));
    setRepliesOpen(true);
  };

  const openHighlight = async (highlight: Highlight) => {
    if (!highlight.storyIds.length) {
      toast.info("This highlight has no stories yet.");
      return;
    }
    const { data, error } = await supabase.from("stories").select("*").in("id", highlight.storyIds);
    if (error) {
      console.error("[stories] Could not open highlight", error);
      toast.error("Could not open highlight.");
      return;
    }
    const storiesById = new Map((data ?? []).map((story) => [story.id, story]));
    openGroup({
      userId: highlight.owner_id,
      profile: highlight.profile,
      stories: highlight.storyIds.flatMap((id) => {
        const story = storiesById.get(id);
        return story ? [{ ...story, profile: highlight.profile }] : [];
      }),
    });
  };

  // Settings links here with ?stories=archive|close-friends|highlights to open the matching tool.
  const storiesTool = searchParams.get("stories");
  useEffect(() => {
    if (!storiesTool || !user) return;
    const next = new URLSearchParams(searchParams);
    next.delete("stories");
    setSearchParams(next, { replace: true });
    if (storiesTool === "archive") void showArchive();
    else if (storiesTool === "highlights") setHighlightsOpen(true);
    else if (storiesTool === "close-friends") {
      void loadCloseFriends().catch((error: unknown) => {
        console.error("[stories] Could not load Close Friends", error);
        toast.error("Could not load Close Friends.");
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storiesTool, user]);

  const openArchivedStory = (story: Tables<"stories">) => {
    openGroup({
      userId: story.user_id,
      profile: { id: story.user_id, username: user?.user_metadata.username ?? "You", avatar_url: null },
      stories: [{ ...story, profile: null }],
    });
    setArchiveOpen(false);
  };

  return (
    <>
      <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
        <div className="scrollbar-hide flex gap-2 overflow-x-auto">
          {!ownGroup && (
            <button
              onClick={() => user ? fileInputRef.current?.click() : toast.info("Sign in to share a story.")}
              className="relative flex h-48 w-28 shrink-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-left"
              aria-label="Create story"
            >
              <div className="h-[72%] w-full overflow-hidden bg-zinc-800">
                {ownAvatar
                  ? <img src={ownAvatar} alt="" className="h-full w-full object-cover" />
                  : <div className="flex h-full w-full items-center justify-center text-3xl font-semibold text-zinc-500">{(user?.user_metadata?.username?.[0] ?? "+").toUpperCase()}</div>}
              </div>
              <span className="absolute left-1/2 top-[72%] flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-zinc-900 bg-primary text-primary-foreground">
                <Plus className="h-4 w-4" />
              </span>
              <span className="flex flex-1 items-end justify-center pb-2 text-xs font-semibold text-white">Create story</span>
            </button>
          )}
          <Input ref={fileInputRef} type="file" accept="image/*,video/mp4,video/quicktime,video/webm" multiple className="hidden" onChange={handleFilesSelected} />
          {orderedGroups.map((group) => {
            const cover = group.stories[group.stories.length - 1];
            const isOwn = group.userId === user?.id;
            return (
              <div key={group.userId} className="relative h-48 w-28 shrink-0">
                <button
                  onClick={() => openGroup(group)}
                  className="relative h-full w-full overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-left"
                  aria-label={`Open ${isOwn ? "your" : `${group.profile?.username ?? "PIXEL user"}'s`} story`}
                >
                  {cover.media_type === "video" && cover.video_url
                    ? <ProtectedVideo src={cover.video_url} bucket="posts" className="pointer-events-none h-full w-full object-cover" muted playsInline preload="metadata" />
                    : <ProtectedImage src={cover.image_url} bucket="posts" alt="" className="h-full w-full object-cover" />}
                  <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/70" />
                  <span className="absolute left-2 top-2 rounded-full bg-primary p-[2px]">
                    <Avatar className="h-9 w-9 border-2 border-zinc-900">
                      <AvatarImage src={group.profile?.avatar_url ?? undefined} />
                      <AvatarFallback>{group.profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback>
                    </Avatar>
                  </span>
                  <span className="absolute inset-x-2 bottom-2 line-clamp-2 text-xs font-semibold text-white drop-shadow">
                    {isOwn ? "Your story" : group.profile?.username ?? "PIXEL user"}
                  </span>
                </button>
                {isOwn && (
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Add to your story"
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground shadow"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <Dialog open={highlightsOpen} onOpenChange={setHighlightsOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Story highlights</DialogTitle></DialogHeader>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {highlights.map((highlight) => (
              <button
                key={highlight.id}
                onClick={() => { setHighlightsOpen(false); void openHighlight(highlight); }}
                className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-muted"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-muted"><Heart className="h-4 w-4 text-primary" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{highlight.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{highlight.owner_id === user?.id ? "You" : highlight.profile?.username ?? "PIXEL user"} · {highlight.storyIds.length} {highlight.storyIds.length === 1 ? "story" : "stories"}</span>
                </span>
              </button>
            ))}
            {!highlights.length && <p className="py-6 text-center text-sm text-muted-foreground">No highlights yet. Open one of your stories and tap Highlight.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedFiles.length > 0} onOpenChange={(open) => { if (!open && !uploading) setSelectedFiles([]); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Share {selectedFiles.length} {selectedFiles.length === 1 ? "story" : "stories"}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Stories stay visible for 24 hours, then move to your archive. You can add them to a highlight.</p>
          <Select value={audience} onValueChange={(value) => setAudience(value as typeof audience)}>
            <SelectTrigger aria-label="Story audience"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="followers">Followers</SelectItem>
              <SelectItem value="close_friends">Close Friends</SelectItem>
              <SelectItem value="public">Public</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-2">
            {selectedFiles.map((file) => <span key={`${file.name}-${file.lastModified}`} className="max-w-full truncate rounded bg-muted px-2 py-1 text-xs">{file.name}</span>)}
          </div>
          <Button onClick={() => void publishStories()} disabled={uploading}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            Share stories
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={closeFriendsOpen} onOpenChange={setCloseFriendsOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Close Friends</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Only you can see this list. Close Friends stories are shared only with these accounts.</p>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {closeFriends.map((friend) => (
              <button key={friend.id} onClick={() => void toggleCloseFriend(friend)} className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-muted">
                <Avatar className="h-9 w-9"><AvatarImage src={friend.avatar_url ?? undefined} /><AvatarFallback>{friend.username?.[0]?.toUpperCase()}</AvatarFallback></Avatar>
                <span className="flex-1 text-sm font-medium">{friend.username}</span>
                <span className="text-xs text-primary">{friend.selected ? "Added" : "Add"}</span>
              </button>
            ))}
            {!closeFriends.length && <p className="py-6 text-center text-sm text-muted-foreground">Follow someone to add them to Close Friends.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Story archive</DialogTitle></DialogHeader>
          <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto">
            {archivedStories.map((story) => (
              <button key={story.id} onClick={() => openArchivedStory(story)} className="aspect-[3/4] overflow-hidden rounded-lg bg-muted">
                {story.media_type === "video" && story.video_url
                  ? <ProtectedVideo src={story.video_url} bucket="posts" className="h-full w-full object-cover" muted />
                  : <ProtectedImage src={story.image_url} bucket="posts" alt="Archived story" className="h-full w-full object-cover" />}
              </button>
            ))}
            {!archivedStories.length && <p className="col-span-3 py-8 text-center text-sm text-muted-foreground">Your archive is empty.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={repliesOpen} onOpenChange={setRepliesOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Story replies</DialogTitle></DialogHeader>
          <div className="max-h-80 space-y-3 overflow-y-auto">
            {storyReplies.map((item) => (
              <div key={item.id} className="flex items-start gap-3">
                <Avatar className="h-8 w-8"><AvatarImage src={item.profile?.avatar_url ?? undefined} /><AvatarFallback>{item.profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{item.profile?.username ?? "PIXEL user"}</p>
                  <p className="break-words text-sm">{item.content}</p>
                  <p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p>
                </div>
              </div>
            ))}
            {!storyReplies.length && <p className="py-6 text-center text-sm text-muted-foreground">No replies yet.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={highlightPickerOpen} onOpenChange={setHighlightPickerOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add to highlight</DialogTitle></DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {highlights.filter((highlight) => highlight.owner_id === user?.id).map((highlight) => (
              <Button key={highlight.id} variant="outline" className="w-full justify-start" onClick={() => void addStoryToHighlight(highlight)}>
                <Heart className="mr-2 h-4 w-4" /> {highlight.title}
              </Button>
            ))}
            {!highlights.some((highlight) => highlight.owner_id === user?.id) && (
              <p className="py-2 text-sm text-muted-foreground">No highlights yet. Create one for this story.</p>
            )}
            <Button className="w-full" onClick={() => { setHighlightPickerOpen(false); void createHighlight(); }}>
              <Plus className="mr-2 h-4 w-4" /> Create a highlight
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!activeStory} onOpenChange={(open) => { if (!open) closeViewer(); }}>
        <DialogContent className="max-w-md overflow-hidden border-none bg-black p-0 text-white">
          {activeStory && selectedGroup && (
            <div className="relative flex min-h-[min(80vh,680px)] flex-col justify-between overflow-hidden bg-black">
              <div className="absolute inset-0">
                {activeStory.media_type === "video" && activeStory.video_url
                  ? <ProtectedVideo key={activeStory.id} src={activeStory.video_url} bucket="posts" autoPlay muted controls playsInline onEnded={goNext} className="h-full w-full object-contain" />
                  : <ProtectedImage src={activeStory.image_url} bucket="posts" alt={activeStory.caption || "Story"} className="h-full w-full object-contain" />}
              </div>
              <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/70" />
              <div className="relative z-10 p-3">
                <div className="mb-3 flex gap-1">
                  {selectedGroup.stories.map((story, index) => (
                    <div key={story.id} className="h-0.5 flex-1 overflow-hidden rounded bg-white/40">
                      <div className={`h-full bg-white ${index < storyIndex ? "w-full" : index === storyIndex && story.media_type !== "video" ? "animate-story-progress" : index === storyIndex ? "w-full" : "w-0"}`} />
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Avatar className="h-8 w-8"><AvatarImage src={selectedGroup.profile?.avatar_url ?? undefined} /><AvatarFallback>{selectedGroup.profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
                  <span className="flex-1 text-sm font-semibold">{selectedGroup.profile?.username ?? "PIXEL creator"}</span>
                  {activeStory.user_id === user?.id && <span className="text-xs text-white/80">{viewerCount} views</span>}
                  {activeStory.user_id === user?.id && <Button variant="ghost" size="sm" className="text-white hover:bg-white/20" onClick={() => void showStoryReplies()}>Replies</Button>}
                  <Button variant="ghost" size="icon" className="text-white hover:bg-white/20" aria-label="Close story" onClick={closeViewer}><X className="h-5 w-5" /></Button>
                </div>
              </div>
              <button aria-label="Previous story" className="absolute inset-y-20 left-0 z-10 w-1/3" onClick={goPrevious} />
              <button aria-label="Next story" className="absolute inset-y-20 right-0 z-10 w-1/3" onClick={goNext} />
              {activeStory.caption && <p className="relative z-10 px-4 text-center text-sm drop-shadow">{activeStory.caption}</p>}
              <div className="relative z-20 flex items-center gap-2 p-3">
                {activeStory.user_id === user?.id ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => void archiveStory()}><Archive className="mr-1 h-4 w-4" /> Archive</Button>
                    <Button size="sm" variant="secondary" onClick={() => setHighlightPickerOpen(true)}><Heart className="mr-1 h-4 w-4" /> Highlight</Button>
                    <div className="flex-1" />
                  </>
                ) : (
                  <>
                    <form onSubmit={sendReply} className="flex min-w-0 flex-1 gap-2">
                      <Input value={reply} onChange={(event) => setReply(event.target.value)} maxLength={500} placeholder="Reply to story…" aria-label="Reply to story" className="border-white/40 bg-black/40 text-white placeholder:text-white/70" />
                      <Button type="submit" size="icon" variant="secondary" aria-label="Send reply" disabled={sendingReply || !reply.trim()}>
                        {sendingReply ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </Button>
                    </form>
                    <div className="flex gap-1">
                      {REACTIONS.map((emoji) => <button key={emoji} aria-label={`React ${emoji}`} onClick={() => void sendReaction(emoji)} className="rounded-full bg-black/40 p-1.5 text-lg">{emoji}</button>)}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
