import { IS_LITE, shrinkPhoto } from "@/lib/lite";
import { mediaStorage } from "@/lib/media-storage";
import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compressVideo } from "@/lib/compress-video";
import { useSearchParams } from "react-router-dom";
import { Heart, Loader2, Plus } from "lucide-react";
import { StoryViewer } from "@/components/StoryViewer";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { MusicPicker } from "@/components/MusicPicker";
import { MusicPlayback } from "@/components/MusicPlayback";
import type { PostMusic } from "@/lib/music";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { Tables } from "@/integrations/supabase/types";
import { tr, trText } from "@/lib/i18n";

type Story = Tables<"stories"> & { profile: StoryProfile | null };
type StoryProfile = Pick<Tables<"profiles">, "id" | "username" | "avatar_url"> & { cover_url?: string | null };
type StoryGroup = { userId: string; profile: StoryProfile | null; stories: Story[] };
type CloseFriendCandidate = StoryProfile & { selected: boolean };
type Highlight = Tables<"story_highlights"> & { storyIds: string[]; profile: StoryProfile | null };

export function StoriesExperience() {
  const { user } = useAuth();
  const [stories, setStories] = useState<Story[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [closeFriends, setCloseFriends] = useState<CloseFriendCandidate[]>([]);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<StoryGroup | null>(null);
  const [storyIndex, setStoryIndex] = useState(0);
  const [audience, setAudience] = useState<"public" | "followers" | "close_friends">("followers");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [music, setMusic] = useState<PostMusic | null>(null);
  const [highlightPickerOpen, setHighlightPickerOpen] = useState(false);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const [ownAvatar, setOwnAvatar] = useState<string | null>(null);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const markSeen = useCallback((id: string) => setSeen((prev) => (prev.has(id) ? prev : new Set(prev).add(id))), []);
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
      ? await db.from("profiles").select("id, username, avatar_url, cover_url").in("id", userIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const profileMap = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    setStories((storyRows ?? []).map((story) => ({ ...story, profile: profileMap.get(story.user_id) ?? null })));
    const storyIds = (storyRows ?? []).map((story) => story.id);
    if (user && storyIds.length) {
      const { data: views } = await supabase.from("story_views").select("story_id").eq("viewer_id", user.id).in("story_id", storyIds);
      setSeen(new Set((views ?? []).map((view) => view.story_id)));
    }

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
      if (active) toast.error(tr("Could not load stories."));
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
    () => {
      // Your story first, then people with stories you haven't seen, then the rest.
      const others = storyGroups.filter((group) => group !== ownGroup);
      const unseen = others.filter((group) => group.stories.some((story) => !seen.has(story.id)));
      const watched = others.filter((group) => !unseen.includes(group));
      return [...(ownGroup ? [ownGroup] : []), ...unseen, ...watched];
    },
    [ownGroup, storyGroups, seen],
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

  const openGroup = (group: StoryGroup, index?: number) => {
    const firstUnseen = group.stories.findIndex((story) => !seen.has(story.id));
    setSelectedGroup(group);
    setStoryIndex(index ?? (group.userId !== user?.id && firstUnseen > 0 ? firstUnseen : 0));
  };

  const closeViewer = () => {
    setSelectedGroup(null);
  };

  const goNext = useCallback(() => {
    if (!selectedGroup) return;
    if (storyIndex < selectedGroup.stories.length - 1) {
      setStoryIndex((index) => index + 1);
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
      return;
    }
    const groupIndex = storyGroups.findIndex((group) => group.userId === selectedGroup.userId);
    const previousGroup = storyGroups[groupIndex - 1];
    if (previousGroup) openGroup(previousGroup, previousGroup.stories.length - 1);
  }, [selectedGroup, storyIndex, storyGroups]);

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
      toast.error(tr("Could not update Close Friends."));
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
      toast.error(tr("Choose images or MP4, MOV, or WebM videos."));
      return;
    }
    if (files.some((file) => file.size > (file.type.startsWith("video/") ? 50 : 10) * 1024 * 1024)) {
      toast.error(tr("Images must be at most 10MB and videos at most 50MB."));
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
        // Lite uploads story photos at phone size.
        const photo = !isVideo && IS_LITE ? await shrinkPhoto(file) : file;
        const extension = video?.ext ?? (photo !== file ? "jpg" : (file.name.split(".").pop()?.toLowerCase() || "jpg"));
        const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await mediaStorage.from("posts").upload(path, video?.file ?? photo, { contentType: video?.contentType ?? (photo.type || file.type) });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        const { data } = mediaStorage.from("posts").getPublicUrl(path);
        rows.push({
          user_id: user.id,
          image_url: data.publicUrl,
          video_url: file.type.startsWith("video/") ? data.publicUrl : null,
          media_type: file.type.startsWith("video/") ? "video" : "image",
          audience,
          music,
        });
      }
      const { error: insertError } = await supabase.from("stories").insert(rows as never);
      if (insertError) throw insertError;
      setSelectedFiles([]);
      setMusic(null);
      toast.success((rows.length === 1 ? tr("{count} story shared", { count: rows.length }) : tr("{count} stories shared", { count: rows.length })));
      await loadStories();
    } catch (error) {
      if (uploadedPaths.length) {
        const { error: cleanupError } = await mediaStorage.from("posts").remove(uploadedPaths);
        if (cleanupError) console.error("[stories] Could not clean up failed uploads", cleanupError);
      }
      console.error("[stories] Could not publish stories", error);
      toast.error(error instanceof Error ? trText(error.message) : tr("Could not publish stories."));
    } finally {
      setUploading(false);
    }
  };

  const createHighlight = async () => {
    if (!user || !activeStory || activeStory.user_id !== user.id) return;
    const title = window.prompt(tr("Name this highlight (up to 50 characters):"))?.trim();
    if (!title) return;
    if (title.length > 50) {
      toast.error(tr("Highlight names must be 50 characters or fewer."));
      return;
    }
    const { data: highlight, error: createError } = await supabase
      .from("story_highlights")
      .insert({ owner_id: user.id, title })
      .select("*")
      .single();
    if (createError) {
      console.error("[stories] Could not create highlight", createError);
      toast.error(tr("Could not create highlight."));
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
      toast.error(tr("Could not add story to highlight."));
      return;
    }
    toast.success(tr("Added to {title}", { title }));
    await loadStories();
  };

  const addStoryToHighlight = async (highlight: Highlight) => {
    if (!activeStory || !user || activeStory.user_id !== user.id) return;
    if (highlight.storyIds.includes(activeStory.id)) {
      toast.info(tr("This story is already in that highlight."));
      return;
    }
    const { error } = await supabase.from("story_highlight_items").insert({
      highlight_id: highlight.id,
      story_id: activeStory.id,
      position: highlight.storyIds.length,
    });
    if (error) {
      console.error("[stories] Could not add to highlight", error);
      toast.error(tr("Could not add story to highlight."));
      return;
    }
    setHighlightPickerOpen(false);
    toast.success(tr("Added to {title}", { title: highlight.title }));
    await loadStories();
  };

  const openHighlight = async (highlight: Highlight) => {
    if (!highlight.storyIds.length) {
      toast.info(tr("This highlight has no stories yet."));
      return;
    }
    const { data, error } = await supabase.from("stories").select("*").in("id", highlight.storyIds);
    if (error) {
      console.error("[stories] Could not open highlight", error);
      toast.error(tr("Could not open highlight."));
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

  // Settings links here with ?stories=close-friends|highlights, and the Create sheet with ?stories=create, to open the matching tool.
  const storiesTool = searchParams.get("stories");
  useEffect(() => {
    if (!storiesTool || !user) return;
    const next = new URLSearchParams(searchParams);
    next.delete("stories");
    setSearchParams(next, { replace: true });
    if (storiesTool === "create") fileInputRef.current?.click();
    else if (storiesTool === "highlights") setHighlightsOpen(true);
    else if (storiesTool === "close-friends") {
      void loadCloseFriends().catch((error: unknown) => {
        console.error("[stories] Could not load Close Friends", error);
        toast.error(tr("Could not load Close Friends."));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storiesTool, user]);

  return (
    <>
      <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
        <div className="scrollbar-hide flex gap-2 overflow-x-auto">
          {!ownGroup && (
            <button
              onClick={() => user ? fileInputRef.current?.click() : toast.info(tr("Sign in to share a story."))}
              className="relative flex h-48 w-28 shrink-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-start"
              aria-label={tr("Create story")}
            >
              <div className="h-[72%] w-full overflow-hidden bg-zinc-800">
                {ownAvatar
                  ? <img src={ownAvatar} alt="" className="h-full w-full object-cover" />
                  : <div className="flex h-full w-full items-center justify-center text-3xl font-semibold text-zinc-500">{(user?.user_metadata?.username?.[0] ?? "+").toUpperCase()}</div>}
              </div>
              <span className="absolute left-1/2 top-[72%] flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-zinc-900 bg-primary text-primary-foreground">
                <Plus className="h-4 w-4" />
              </span>
              <span className="flex flex-1 items-end justify-center pb-2 text-xs font-semibold text-white">{tr("Create story")}</span>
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
                  className="relative h-full w-full overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-start"
                  aria-label={isOwn ? tr("Open your story") : tr("Open {username}'s story", { username: group.profile?.username ?? tr("PIXEL user") })}
                >
                  {cover.media_type === "video" && cover.video_url
                    ? <ProtectedVideo src={cover.video_url} bucket="posts" className="pointer-events-none h-full w-full object-cover" muted playsInline preload={IS_LITE ? "none" : "metadata"} />
                    : <ProtectedImage src={cover.image_url} bucket="posts" alt="" className="h-full w-full object-cover" />}
                  <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/70" />
                  {group.profile?.cover_url && <img src={group.profile.cover_url} alt="" className="absolute inset-x-0 top-0 h-14 w-full object-cover opacity-90 [mask-image:linear-gradient(to_bottom,black,transparent)]" />}
                  <span className={`absolute start-2 top-2 rounded-full p-[2px] ${!isOwn && group.stories.every((story) => seen.has(story.id)) ? "bg-white/40" : "bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-primary"}`}>
                    <Avatar className="h-9 w-9 border-2 border-zinc-900">
                      <AvatarImage src={group.profile?.avatar_url ?? undefined} />
                      <AvatarFallback>{group.profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback>
                    </Avatar>
                  </span>
                  <span className="absolute inset-x-2 bottom-2 line-clamp-2 text-xs font-semibold text-white drop-shadow">
                    {isOwn ? tr("Your story") : group.profile?.username ?? tr("PIXEL user")}
                  </span>
                </button>
                {isOwn && (
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    aria-label={tr("Add to your story")}
                    className="absolute end-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground shadow"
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
          <DialogHeader><DialogTitle>{tr("Story highlights")}</DialogTitle></DialogHeader>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {highlights.map((highlight) => (
              <button
                key={highlight.id}
                onClick={() => { setHighlightsOpen(false); void openHighlight(highlight); }}
                className="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-muted"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-muted"><Heart className="h-4 w-4 text-primary" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{highlight.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{highlight.storyIds.length === 1 ? tr("{owner_id} · {count} story", { owner_id: highlight.owner_id === user?.id ? tr("You") : highlight.profile?.username ?? tr("PIXEL user"), count: highlight.storyIds.length }) : tr("{owner_id} · {count} stories", { owner_id: highlight.owner_id === user?.id ? tr("You") : highlight.profile?.username ?? tr("PIXEL user"), count: highlight.storyIds.length })}</span>
                </span>
              </button>
            ))}
            {!highlights.length && <p className="py-6 text-center text-sm text-muted-foreground">{tr("No highlights yet. Open one of your stories and tap Highlight.")}</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedFiles.length > 0} onOpenChange={(open) => { if (!open && !uploading) setSelectedFiles([]); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{selectedFiles.length === 1 ? tr("Share {count} story", { count: selectedFiles.length }) : tr("Share {count} stories", { count: selectedFiles.length })}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{tr("Stories stay visible for 24 hours. You can add them to a highlight to keep them.")}</p>
          <Select value={audience} onValueChange={(value) => setAudience(value as typeof audience)}>
            <SelectTrigger aria-label={tr("Story audience")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="followers">{tr("Followers")}</SelectItem>
              <SelectItem value="close_friends">{tr("Close Friends")}</SelectItem>
              <SelectItem value="public">{tr("Public")}</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-2">
            <div className="w-full"><MusicPicker value={music} onChange={setMusic} /></div>
            {selectedFiles.map((file) => <span key={`${file.name}-${file.lastModified}`} className="max-w-full truncate rounded bg-muted px-2 py-1 text-xs">{file.name}</span>)}
          </div>
          <Button onClick={() => void publishStories()} disabled={uploading}>
            {uploading ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Plus className="me-2 h-4 w-4" />}
            {tr("Share stories")}
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={closeFriendsOpen} onOpenChange={setCloseFriendsOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Close Friends")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{tr("Only you can see this list. Close Friends stories are shared only with these accounts.")}</p>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {closeFriends.map((friend) => (
              <button key={friend.id} onClick={() => void toggleCloseFriend(friend)} className="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-muted">
                <Avatar className="h-9 w-9"><AvatarImage src={friend.avatar_url ?? undefined} /><AvatarFallback>{friend.username?.[0]?.toUpperCase()}</AvatarFallback></Avatar>
                <span className="flex-1 text-sm font-medium">{friend.username}</span>
                <span className="text-xs text-primary">{friend.selected ? tr("Added") : tr("Add")}</span>
              </button>
            ))}
            {!closeFriends.length && <p className="py-6 text-center text-sm text-muted-foreground">{tr("Follow someone to add them to Close Friends.")}</p>}
          </div>
        </DialogContent>
      </Dialog>


      <Dialog open={highlightPickerOpen} onOpenChange={setHighlightPickerOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Add to highlight")}</DialogTitle></DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {highlights.filter((highlight) => highlight.owner_id === user?.id).map((highlight) => (
              <Button key={highlight.id} variant="outline" className="w-full justify-start" onClick={() => void addStoryToHighlight(highlight)}>
                <Heart className="me-2 h-4 w-4" /> {highlight.title}
              </Button>
            ))}
            {!highlights.some((highlight) => highlight.owner_id === user?.id) && (
              <p className="py-2 text-sm text-muted-foreground">{tr("No highlights yet. Create one for this story.")}</p>
            )}
            <Button className="w-full" onClick={() => { setHighlightPickerOpen(false); void createHighlight(); }}>
              <Plus className="me-2 h-4 w-4" /> {tr("Create a highlight")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {activeStory && selectedGroup && (
        <StoryViewer group={selectedGroup} index={storyIndex} userId={user?.id ?? null} paused={highlightPickerOpen}
          onNext={goNext} onPrevious={goPrevious} onClose={closeViewer} onSeen={markSeen}
          onHighlight={() => setHighlightPickerOpen(true)}
          onDeleted={(id) => {
            const rest = selectedGroup.stories.filter((s) => s.id !== id);
            setStories((all) => all.filter((s) => s.id !== id));
            if (!rest.length) closeViewer();
            else { setSelectedGroup({ ...selectedGroup, stories: rest }); setStoryIndex((i) => Math.min(i, rest.length - 1)); }
          }} />
      )}
    </>
  );
}
