import { useMyLevel } from "@/hooks/useMyLevel";
import { mediaStorage } from "@/lib/media-storage";
import { useState, useRef, useEffect } from "react";
import { MusicPicker } from "@/components/MusicPicker";
import { MediaEditor, type EditorResult } from "@/components/MediaEditor";
import { photoForUpload, type Edits } from "@/lib/media-edit";
import type { PostMusic } from "@/lib/music";
import { compressVideo } from "@/lib/compress-video";
import { Link, useNavigate } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimeAI } from "@/components/PrimeAI";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TagPeopleDialog } from "@/components/TagPeople";
import { MAX_PHOTOS, type TaggedPerson } from "@/lib/posts";
import { db, errMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { SeriesPicker } from "@/components/SeriesPicker";
import { pickIsReady, seriesFor, type SeriesPick } from "@/lib/series";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Upload, Loader2, Camera as CameraIcon, Globe, Users, Lock, CalendarClock, Wand2, ArrowLeft, ArrowRight, Plus, Trash2, UserRoundPlus, FileText, Ban } from "lucide-react";
import { format } from "date-fns";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { COMMENTS_FROM, POST_AUDIENCES, type CommentsFrom, type PostAudience } from "@/lib/reactions";
import { BACKDROPS, BACKDROP_MAX, backdropOf, backdropTextSize } from "@/lib/backdrops";
import { readDrafts, withDraft, writeDrafts, type Draft } from "@/lib/drafts";
import { formatDistanceToNow } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const AUDIENCE_ICONS = { public: Globe, friends: Users, only_me: Lock } as const;
import { Input } from "@/components/ui/input";
import { tr, trRich } from "@/lib/i18n";
import { ShareToPicker } from "@/components/ShareToPicker";
import { crosspost, crosspostSummary, rememberPicks, targetKey, type ShareTarget } from "@/lib/accounts-center";

/** A Date as the value of a datetime-local input, in the device's time zone. */
const toLocalInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");
const SCHEDULE_MAX_DAYS = 30;

interface Media { id: string; kind: "image" | "video"; original: File; file: File; edited: boolean; edits?: Edits; preview: string }
const newMedia = (file: File): Media => ({ id: crypto.randomUUID(), kind: file.type.startsWith("video/") ? "video" : "image", original: file, file, edited: false, preview: URL.createObjectURL(file) });
const replaceAll = (old: Media[], next: Media[]) => { old.forEach((item) => URL.revokeObjectURL(item.preview)); return next; };

const Create = () => {
  const { user } = useAuth();
  const { level } = useMyLevel();
  const navigate = useNavigate();
  const [caption, setCaption] = useState("");
  const [music, setMusic] = useState<PostMusic | null>(null);
  // One video, or up to ten photos in the order they will show.
  const [media, setMedia] = useState<Media[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Media | null>(null);
  const [series, setSeries] = useState<SeriesPick>(null);
  const [tagged, setTagged] = useState<TaggedPerson[]>([]);
  const [tagOpen, setTagOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const current = media.find((item) => item.id === currentId) ?? media[0];
  const mediaType = current?.kind ?? "image";
  const [audience, setAudience] = useState<PostAudience>("public");
  const [shareTo, setShareTo] = useState<ShareTarget[]>([]);
  const [commentsFrom, setCommentsFrom] = useState<CommentsFrom>("everyone");
  const [backdropKey, setBackdropKey] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  useEffect(() => { if (user) setDrafts(readDrafts(user.id)); }, [user]);
  const [feeling, setFeeling] = useState("");
  const [location, setLocation] = useState("");
  const [pollOn, setPollOn] = useState(() => new URLSearchParams(window.location.search).get("poll") === "1");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [scheduleOn, setScheduleOn] = useState(false);
  const [scheduleAt, setScheduleAt] = useState(() => toLocalInput(new Date(Date.now() + 60 * 60 * 1000)));
  const canSchedule = level >= 2;
  // A background is for words alone: no photo, video or poll.
  const canHaveBackdrop = !media.length && !pollOn && caption.trim().length <= BACKDROP_MAX;
  const backdrop = canHaveBackdrop ? backdropOf(backdropKey, caption) : undefined;

  const storeDrafts = (next: Draft[]) => {
    if (!user) return false;
    try { writeDrafts(user.id, next); } catch (error) {
      console.error("[create] Could not save drafts", error);
      toast.error(tr("Your device has no room for the draft."));
      return false;
    }
    setDrafts(next);
    return true;
  };
  const saveDraft = () => {
    const id = draftId ?? crypto.randomUUID();
    const draft: Draft = { id, savedAt: new Date().toISOString(), caption, audience, commentsFrom, backdrop: backdropKey, feeling, location, music, tagged, pollOptions: pollOn ? pollOptions : null };
    if (!storeDrafts(withDraft(drafts, draft))) return;
    setDraftId(id);
    toast.success(media.length ? tr("Draft saved on this device, without the photos or video.") : tr("Draft saved on this device."));
  };
  const openDraft = (draft: Draft) => {
    setDraftId(draft.id);
    setCaption(draft.caption);
    setAudience(draft.audience ?? "public");
    setCommentsFrom(draft.commentsFrom ?? "everyone");
    setBackdropKey(draft.backdrop ?? null);
    setFeeling(draft.feeling ?? "");
    setLocation(draft.location ?? "");
    setMusic(draft.music ?? null);
    setTagged(draft.tagged ?? []);
    setPollOn(!!draft.pollOptions);
    setPollOptions(draft.pollOptions ?? ["", ""]);
    setDraftsOpen(false);
  };
  const removeDraft = (id: string) => {
    if (storeDrafts(drafts.filter((draft) => draft.id !== id)) && draftId === id) setDraftId(null);
  };

  /** A photo or video on its own goes straight into the editor, and joins the post when that is done. */
  const openEditor = (picked: File) => setEditing(newMedia(picked));

  const handleEdited = (r: EditorResult) => {
    if (!editing) return;
    const item: Media = { ...editing, file: r.file, edited: r.edited, edits: r.edits, preview: URL.createObjectURL(r.file) };
    URL.revokeObjectURL(editing.preview);
    setMedia((items) => items.some((other) => other.id === item.id) ? items.map((other) => (other.id === item.id ? item : other))
      : adding.current && item.kind === "image" ? [...items, item].slice(0, MAX_PHOTOS) : replaceAll(items, [item]));
    adding.current = false;
    setCurrentId(item.id);
    setEditing(null);
  };

  const removePhoto = (id: string) => {
    const index = media.findIndex((item) => item.id === id);
    URL.revokeObjectURL(media[index].preview);
    const rest = media.filter((item) => item.id !== id);
    setMedia(rest);
    setCurrentId(rest[Math.min(index, rest.length - 1)]?.id ?? null);
  };
  const movePhoto = (id: string, by: -1 | 1) => setMedia((items) => {
    const from = items.findIndex((item) => item.id === id), to = from + by;
    if (to < 0 || to >= items.length) return items;
    const next = [...items];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });

  // Pick up a photo captured from the /camera route, or open the picker when the Create sheet asked for it.
  useEffect(() => {
    const data = sessionStorage.getItem("camera_capture");
    if (data) {
      sessionStorage.removeItem("camera_capture");
      fetch(data)
        .then((r) => r.blob())
        .then((blob) => openEditor(new File([blob], "camera.jpg", { type: "image/jpeg" })));
    } else if (new URLSearchParams(window.location.search).get("pick") === "1") {
      fileInputRef.current?.click();
    }
  }, []);

  const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
  const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
  const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

  const adding = useRef(false);
  const handleFiles = (event: React.ChangeEvent<HTMLInputElement>, add: boolean) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    if (files.some((picked) => picked.size > MAX_FILE_SIZE)) return void toast.error(tr("File too large. Maximum size is 50MB."));
    if (files.some((picked) => !ALLOWED_IMAGE_TYPES.includes(picked.type) && !ALLOWED_VIDEO_TYPES.includes(picked.type))) {
      return void toast.error(tr("Invalid file type. Please upload an image or video."));
    }
    adding.current = add;
    if (files.length === 1 && (!add || files[0].type.startsWith("image/"))) return openEditor(files[0]);
    if (files.some((picked) => picked.type.startsWith("video/"))) return void toast.error(tr("A post can have one video, or up to 10 photos."));
    const room = MAX_PHOTOS - (add ? media.length : 0);
    if (files.length > room) toast.info(tr("A post can have up to {MAX_PHOTOS} photos, so we kept the first {room} you picked.", { MAX_PHOTOS, room }));
    const picked = files.slice(0, room).map(newMedia);
    setMedia((items) => add ? [...items, ...picked] : replaceAll(items, picked));
    setCurrentId(picked[0].id);
  };

  // Moderation is best-effort: if the checker is unavailable, don't block posting.
  const runSafetyCheck = async (body: { caption: string; imageUrls?: string[] }) => {
    const { data, error } = await supabase.functions.invoke("post-safety-check", { body });
    if (!error && data && data.safe === false) throw new Error(data.reason || tr("This post looks like it breaks our community guidelines."));
  };

  // Only plain public posts go to the other apps.
  const shareBlock = audience !== "public" ? tr("Only public posts can be shared to other apps")
    : pollOn ? tr("Polls stay on PIXEL") : scheduleOn && canSchedule ? tr("Scheduled posts aren't shared to other apps") : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const options = pollOn ? pollOptions.map((o) => o.trim()).filter(Boolean) : [];
    if (!media.length && pollOn && options.length < 2) return toast.error(tr("A poll needs at least two options"));
    if (!media.length && !caption.trim() && !pollOn) return toast.error(tr("Add a photo, video or some text"));
    if (mediaType === "video" && !pickIsReady(series)) return toast.error(tr("Give the series a name"));
    let scheduledFor: Date | null = null;
    if (scheduleOn && canSchedule) {
      scheduledFor = new Date(scheduleAt);
      const ahead = scheduledFor.getTime() - Date.now();
      if (Number.isNaN(ahead) || ahead < 5 * 60 * 1000) return toast.error(tr("Pick a time at least 5 minutes from now"));
      if (ahead > SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000) return toast.error(tr("You can schedule up to {SCHEDULE_MAX_DAYS} days ahead", { SCHEDULE_MAX_DAYS }));
    }
    // Chosen here so mention notifications can link to the post.
    const postId = crypto.randomUUID();
    const extra = {
      id: postId,
      feeling: feeling.trim() || null, location: location.trim() || null, poll_options: options.length >= 2 ? options : null, music,
      backdrop: backdrop?.key ?? null, comments_from: commentsFrom,
      ...(scheduledFor ? { created_at: scheduledFor.toISOString() } : {}),
    };
    setLoading(true);
    const uploaded: string[] = [];
    let saving = false;
    try {
      if (!media.length) {
        await runSafetyCheck({ caption: [caption, ...options].join("\n") });
        saving = true;
        const { error: insertError } = await db.from("posts").insert({ user_id: user.id, media_type: "image", caption, audience, ...extra });
        if (insertError) throw insertError;
      } else if (mediaType === "video") {
        const { file, edited } = media[0];
        let video: { file: Blob; ext: string; contentType: string };
        if (edited) {
          // The editor already re-encoded it at upload size.
          video = { file, ext: file.name.split(".").pop() || "mp4", contentType: file.type || "video/mp4" };
        } else {
          const toastId = toast.loading(tr("Optimising video…"));
          video = await compressVideo(file, (p) => toast.loading(tr("Optimising video… {round}%", { round: Math.round(p * 100) }), { id: toastId }), { hd: level >= 2 });
          toast.dismiss(toastId);
        }
        const fileName = `${user.id}/${crypto.randomUUID()}.${video.ext}`;
        uploaded.push(fileName);
        const { error: uploadError } = await mediaStorage.from("posts").upload(fileName, video.file, { contentType: video.contentType });
        if (uploadError) throw uploadError;
        const url = mediaStorage.from("posts").getPublicUrl(fileName).data.publicUrl;
        await runSafetyCheck({ caption: [caption, series && "title" in series ? series.title : ""].filter(Boolean).join("\n") });
        const seriesId = await seriesFor(user.id, series);
        if (seriesId) setSeries({ id: seriesId }); // so a second try doesn't start it again
        saving = true;
        const { error: insertError } = await db.from("posts").insert({ ...extra, user_id: user.id, image_url: url, video_url: url, media_type: "video", caption, audience, series_id: seriesId });
        if (insertError) throw insertError;
      } else {
        const urls: string[] = [];
        for (const [index, item] of media.entries()) {
          if (media.length > 1) setProgress(tr("Uploading photo {index} of {count}...", { index: index + 1, count: media.length }));
          const photo = await photoForUpload(item.file, item.edited);
          const fileName = `${user.id}/${crypto.randomUUID()}.${photo.type === "image/gif" ? "gif" : "jpg"}`;
          uploaded.push(fileName);
          const { error: uploadError } = await mediaStorage.from("posts").upload(fileName, photo);
          if (uploadError) throw uploadError;
          urls.push(mediaStorage.from("posts").getPublicUrl(fileName).data.publicUrl);
        }
        setProgress("");
        await runSafetyCheck({ caption, imageUrls: urls });
        saving = true;
        const { error: insertError } = await db.from("posts").insert({ ...extra, user_id: user.id, image_url: urls[0], photos: urls.length > 1 ? urls : null, media_type: "image", caption, audience });
        if (insertError) throw insertError;
      }
      uploaded.length = 0; // they belong to the post now
      if (draftId) storeDrafts(drafts.filter((draft) => draft.id !== draftId));
      if (tagged.length) {
        const { error: tagError } = await db.rpc("tag_people", { _post: postId, _people: tagged.map((person) => person.id) });
        if (tagError) {
          console.error("[create] Could not tag people", tagError);
          toast.error(tr("Your post is up, but tagging didn't work. You can tag people from the post's menu."));
        }
      }
      if (!shareBlock) rememberPicks(shareTo.map(targetKey));
      if (!scheduledFor && !shareBlock && shareTo.length) {
        // Accounts Center: the server copies this post to the ticked apps as each account's own post.
        const sum = crosspostSummary(await crosspost(postId, shareTo));
        if (sum.ok) toast.success(sum.ok);
        if (sum.failed) toast.error(sum.failed);
      }
      if (scheduledFor) {
        toast.success(tr("Post scheduled for {format}", { format: format(scheduledFor, "PPp") }));
        navigate(`/profile/${user.id}`);
        return;
      }
      const mentioned = Array.from(new Set((caption.match(/@[A-Za-z0-9_.]{2,30}/g) ?? []).map((m) => m.slice(1).toLowerCase()))).slice(0, 10);
      if (mentioned.length) {
        const { data: people } = await db.from("profiles").select("id, username").in("username", mentioned);
        const rows = ((people ?? []) as { id: string }[]).filter((person) => person.id !== user.id)
          .map((person) => ({ user_id: person.id, from_user_id: user.id, type: "mention", post_id: postId, title: "You were mentioned", body: caption.substring(0, 100) }));
        if (rows.length) await db.from("notifications").insert(rows);
      }
      toast.success(tr("Post created successfully!"));
      navigate("/home");
    } catch (error: unknown) {
      toast.error(errMessage(error, tr("Could not create post")));
      // Nothing was posted, so nothing stays behind online. If the connection dropped while saving, the post may
      // exist after all, so its files are left alone.
      if (uploaded.length && (!saving || (error as { code?: string }).code)) void mediaStorage.from("posts").remove(uploaded);
    } finally {
      setLoading(false);
      setProgress("");
    }
  };

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-2xl">
        <Card className="shadow-elevated">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-2xl">{tr("Create New Post")}</CardTitle>
            <div className="flex gap-2">
              {drafts.length > 0 && <Button type="button" size="sm" variant="secondary" onClick={() => setDraftsOpen(true)} className="gap-1"><FileText className="h-4 w-4" /> {tr("Drafts")} ({drafts.length})</Button>}
              <Button type="button" size="sm" variant="secondary" onClick={() => navigate("/camera")} className="gap-1">
                <CameraIcon className="h-4 w-4" /> <span className={drafts.length ? "hidden sm:inline" : ""}>{tr("Camera")}</span>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-4">
                <label
                  htmlFor="file-upload"
                  className="flex flex-col items-center justify-center w-full h-64 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 transition-colors overflow-hidden"
                >
                  {current ? (
                    current.kind === "video" ? (
                      <video src={current.preview} className="w-full h-full object-cover rounded-lg" controls muted />
                    ) : (
                      <img src={current.preview} alt={tr("Preview")} className="w-full h-full object-cover rounded-lg" />
                    )
                  ) : (
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                      <Upload className="h-12 w-12 text-muted-foreground mb-3" />
                      <p className="text-sm text-muted-foreground">{tr("Upload up to {MAX_PHOTOS} photos, or a video", { MAX_PHOTOS })}</p>
                    </div>
                  )}
                  <Input ref={fileInputRef} id="file-upload" type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => handleFiles(e, false)} />
                </label>
                <input ref={addInputRef} type="file" multiple accept="image/*" aria-label={tr("Add photos")} className="hidden" onChange={(e) => handleFiles(e, true)} />
                {current && mediaType === "image" && (
                  <ul aria-label={tr("Photos in this post")} className="flex gap-2 overflow-x-auto pb-1">
                    {media.length > 1 && media.map((item, index) => (
                      <li key={item.id} className="relative shrink-0">
                        <button type="button" onClick={() => setCurrentId(item.id)} aria-pressed={item.id === current.id} aria-label={tr("Photo {index}", { index: index + 1 })}
                          className={`block h-16 w-16 overflow-hidden rounded-lg border-2 ${item.id === current.id ? "border-primary" : "border-transparent"}`}>
                          <img src={item.preview} alt="" className="h-full w-full object-cover" />
                        </button>
                        <span aria-hidden className="pointer-events-none absolute start-1 top-1 rounded bg-black/70 px-1 text-[10px] font-semibold text-white">{index + 1}</span>
                      </li>
                    ))}
                    {media.length < MAX_PHOTOS && (
                      <li className="shrink-0">
                        <button type="button" disabled={loading} onClick={() => addInputRef.current?.click()} className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed text-[10px] text-muted-foreground hover:bg-muted/50">
                          <Plus className="h-5 w-5" />{tr("Add photo")}
                        </button>
                      </li>
                    )}
                  </ul>
                )}
                {current && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="secondary" className="gap-1" disabled={loading} onClick={() => setEditing({ ...current, preview: URL.createObjectURL(current.original) })}>
                      <Wand2 className="h-4 w-4" /> {mediaType === "video" ? tr("Edit video") : tr("Edit photo")}
                    </Button>
                    {media.length > 1 ? (
                      <>
                        <Button type="button" size="sm" variant="ghost" disabled={loading || current.id === media[0].id} aria-label={tr("Move photo earlier")} onClick={() => movePhoto(current.id, -1)}><ArrowLeft className="h-4 w-4" /></Button>
                        <Button type="button" size="sm" variant="ghost" disabled={loading || current.id === media[media.length - 1].id} aria-label={tr("Move photo later")} onClick={() => movePhoto(current.id, 1)}><ArrowRight className="h-4 w-4" /></Button>
                        <Button type="button" size="sm" variant="ghost" className="gap-1" disabled={loading} onClick={() => removePhoto(current.id)}><Trash2 className="h-4 w-4" /> {tr("Remove")}</Button>
                      </>
                    ) : <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={() => fileInputRef.current?.click()}>{tr("Change")}</Button>}
                  </div>
                )}

                {current && mediaType === "video" && <SeriesPicker value={series} onChange={setSeries} />}

                {backdrop ? (
                  <div className="flex min-h-[220px] items-center rounded-xl px-5 py-8" style={{ background: backdrop.css }}>
                    <Textarea placeholder={tr("Write something...")} value={caption} onChange={(e) => setCaption(e.target.value)} rows={Math.min(8, Math.max(2, Math.ceil(caption.length / 22), caption.split("\n").length))}
                      className={`resize-none border-0 !bg-transparent text-center !backdrop-blur-none font-bold leading-snug text-white shadow-none placeholder:text-white/60 focus-visible:ring-1 focus-visible:ring-white/40 focus-visible:ring-offset-0 ${backdropTextSize(caption)}`} />
                  </div>
                ) : <Textarea placeholder={tr("Write a caption...")} value={caption} onChange={(e) => setCaption(e.target.value)} rows={4} className="resize-none" />}
                {canHaveBackdrop && (
                  <div role="radiogroup" aria-label={tr("Background")} className="flex gap-2 overflow-x-auto p-1">
                    <button type="button" role="radio" aria-checked={!backdrop} aria-label={tr("No background")} title={tr("No background")} onClick={() => setBackdropKey(null)}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/20 text-muted-foreground ${backdrop ? "" : "ring-2 ring-primary"}`}><Ban className="h-4 w-4" /></button>
                    {BACKDROPS.map((option) => (
                      <button key={option.key} type="button" role="radio" aria-checked={backdrop?.key === option.key} aria-label={option.name} title={option.name} onClick={() => setBackdropKey(option.key)}
                        className={`h-9 w-9 shrink-0 rounded-lg border border-white/20 ${backdrop?.key === option.key ? "ring-2 ring-primary" : ""}`} style={{ background: option.css }} />
                    ))}
                  </div>
                )}
                <MusicPicker value={music} onChange={setMusic} />

                <div className="grid grid-cols-2 gap-2">
                  <Input value={feeling} onChange={(e) => setFeeling(e.target.value)} maxLength={60} placeholder={tr("😊 Feeling… (optional)")} aria-label={tr("Feeling")} />
                  <Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder={tr("📍 Location (optional)")} aria-label={tr("Location")} />
                </div>
                <Button type="button" size="sm" variant="secondary" className="max-w-full gap-1" onClick={() => setTagOpen(true)}>
                  <UserRoundPlus className="h-4 w-4 shrink-0" /><span className="truncate">{tagged.length ? tr("With {map}", { map: tagged.map((person) => person.username).join(", ") }) : tr("Tag people")}</span>
                </Button>
                <TagPeopleDialog open={tagOpen} onOpenChange={setTagOpen} tagged={tagged} onSave={(people) => { setTagged(people); setTagOpen(false); }} />
                <p className="text-xs text-muted-foreground">{tr("Tip: use #hashtags and @username mentions in your caption.")}</p>

                <div className="space-y-2 rounded-lg border border-white/10 p-3">
                  <label className="flex items-center justify-between text-sm font-medium">
                    {tr("Add a poll")}
                    <input type="checkbox" checked={pollOn} onChange={(e) => setPollOn(e.target.checked)} aria-label={tr("Add a poll")} />
                  </label>
                  {pollOn && (
                    <div className="space-y-2">
                      {pollOptions.map((option, i) => (
                        <Input key={i} value={option} maxLength={80} placeholder={tr("Option {i}", { i: i + 1 })} onChange={(e) => setPollOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))} />
                      ))}
                      {pollOptions.length < 6 && <Button type="button" size="sm" variant="secondary" onClick={() => setPollOptions((prev) => [...prev, ""])}>{tr("+ Add option")}</Button>}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">{tr("Who can see this post?")}</p>
                  <Select value={audience} onValueChange={(value) => setAudience(value as PostAudience)}>
                    <SelectTrigger aria-label={tr("Post audience")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {POST_AUDIENCES.map((option) => {
                        const Icon = AUDIENCE_ICONS[option.key];
                        return (
                          <SelectItem key={option.key} value={option.key}>
                            <span className="flex items-center gap-2">
                              <Icon className="h-4 w-4" />
                              <span className="font-medium">{option.label}</span>
                              <span className="text-xs text-muted-foreground">{option.description}</span>
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <ShareToPicker disabledReason={shareBlock} onChange={setShareTo} />
                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">{tr("Who can comment?")}</p>
                  <Select value={commentsFrom} onValueChange={(value) => setCommentsFrom(value as CommentsFrom)}>
                    <SelectTrigger aria-label={tr("Who can comment?")}><SelectValue /></SelectTrigger>
                    <SelectContent>{COMMENTS_FROM.map((option) => <SelectItem key={option.key} value={option.key}>{option.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-white/10 p-3">
                {canSchedule ? (
                  <>
                    <label className="flex items-center justify-between text-sm font-medium">
                      <span className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> {tr("Schedule for later")}</span>
                      <input type="checkbox" checked={scheduleOn} onChange={(e) => setScheduleOn(e.target.checked)} aria-label={tr("Schedule for later")} />
                    </label>
                    {scheduleOn && (
                      <div className="space-y-1">
                        <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} aria-label={tr("Publish at")}
                          min={toLocalInput(new Date(Date.now() + 5 * 60 * 1000))}
                          max={toLocalInput(new Date(Date.now() + SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000))} />
                        <p className="text-xs text-muted-foreground">{tr("Only you can see it until then. Mentions don't notify people for scheduled posts.")}</p>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CalendarClock className="h-4 w-4" />
                    <span>{trRich("Schedule posts up to 30 days ahead with <plan>Nova</plan>.", { plan: (t) => <Link to="/premium" className="text-primary underline">{t}</Link> })}</span>
                  </p>
                )}
              </div>

              <Button type="submit" disabled={loading || (!media.length && !caption.trim() && !pollOn)} className="w-full bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] hover:opacity-90 transition-opacity">
                {loading ? (<><Loader2 className="me-2 h-4 w-4 animate-spin" />{progress || (scheduleOn && canSchedule ? tr("Scheduling...") : tr("Posting..."))}</>) : scheduleOn && canSchedule ? tr("Schedule Post") : tr("Share Post")}
              </Button>
              <Button type="button" variant="ghost" className="w-full gap-2" disabled={loading || (!caption.trim() && !pollOptions.some((option) => option.trim()))} onClick={saveDraft}>
                <FileText className="h-4 w-4" /> {tr("Save draft")}
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
      <Dialog open={draftsOpen} onOpenChange={setDraftsOpen}>
        <DialogContent className="glass max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("Drafts")}</DialogTitle><DialogDescription>{tr("They are saved on this device only.")}</DialogDescription></DialogHeader>
          <ul className="space-y-2">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04]">
                <button type="button" onClick={() => openDraft(draft)} className="min-w-0 flex-1 p-3 text-start">
                  <span className="line-clamp-2 break-words text-sm">{draft.caption.trim() || tr("Poll")}</span>
                  <span className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(draft.savedAt), { addSuffix: true })}</span>
                </button>
                <Button type="button" variant="ghost" size="icon" aria-label={tr("Delete draft")} onClick={() => removeDraft(draft.id)}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
            {drafts.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{tr("No drafts.")}</p>}
          </ul>
        </DialogContent>
      </Dialog>
      {editing && (
        <MediaEditor file={editing.original} kind={editing.kind} initial={editing.edits} music={music} onMusic={setMusic} hd={level >= 2}
          onDone={handleEdited} onCancel={() => { URL.revokeObjectURL(editing.preview); setEditing(null); adding.current = false; }} />
      )}
      <PrimeAI />
      <BottomNav />
    </div>
  );
};

export default Create;
