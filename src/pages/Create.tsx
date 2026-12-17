import { useMyLevel } from "@/hooks/useMyLevel";
import { mediaStorage } from "@/lib/media-storage";
import { useState, useRef, useEffect } from "react";
import { MusicPicker } from "@/components/MusicPicker";
import type { PostMusic } from "@/lib/music";
import { compressVideo } from "@/lib/compress-video";
import { Link, useNavigate } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimeAI } from "@/components/PrimeAI";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Upload, Loader2, Camera as CameraIcon, Globe, Users, Lock, CalendarClock } from "lucide-react";
import { format } from "date-fns";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { POST_AUDIENCES, type PostAudience } from "@/lib/reactions";

const AUDIENCE_ICONS = { public: Globe, friends: Users, only_me: Lock } as const;
import { Input } from "@/components/ui/input";

/** A Date as the value of a datetime-local input, in the device's time zone. */
const toLocalInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");
const SCHEDULE_MAX_DAYS = 30;

const FILTERS = [
  { name: "Normal", css: "" },
  { name: "Warm", css: "sepia(30%) saturate(140%) brightness(110%)" },
  { name: "Cool", css: "saturate(80%) hue-rotate(20deg) brightness(105%)" },
  { name: "Vintage", css: "sepia(50%) contrast(90%) brightness(90%)" },
  { name: "B&W", css: "grayscale(100%)" },
  { name: "Vivid", css: "saturate(180%) contrast(110%)" },
  { name: "Fade", css: "contrast(80%) brightness(115%) saturate(70%)" },
  { name: "Drama", css: "contrast(130%) brightness(90%) saturate(120%)" },
];

const Create = () => {
  const { user } = useAuth();
  const { level } = useMyLevel();
  const navigate = useNavigate();
  const [caption, setCaption] = useState("");
  const [music, setMusic] = useState<PostMusic | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState(0);
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [audience, setAudience] = useState<PostAudience>("public");
  const [feeling, setFeeling] = useState("");
  const [location, setLocation] = useState("");
  const [pollOn, setPollOn] = useState(false);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [scheduleOn, setScheduleOn] = useState(false);
  const [scheduleAt, setScheduleAt] = useState(() => toLocalInput(new Date(Date.now() + 60 * 60 * 1000)));
  const canSchedule = level >= 2;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Pick up a photo captured from the /camera route
  useEffect(() => {
    const data = sessionStorage.getItem("camera_capture");
    if (data) {
      sessionStorage.removeItem("camera_capture");
      setPreview(data);
      setMediaType("image");
      // Convert data URL to File so handleSubmit's upload path still works
      fetch(data)
        .then((r) => r.blob())
        .then((blob) => setFile(new File([blob], "camera.jpg", { type: "image/jpeg" })));
    }
  }, []);

  const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
  const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
  const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      if (selectedFile.size > MAX_FILE_SIZE) {
        toast.error("File too large. Maximum size is 50MB.");
        return;
      }
      if (!ALLOWED_IMAGE_TYPES.includes(selectedFile.type) && !ALLOWED_VIDEO_TYPES.includes(selectedFile.type)) {
        toast.error("Invalid file type. Please upload an image or video.");
        return;
      }
      setFile(selectedFile);
      if (selectedFile.type.startsWith("video/")) {
        setMediaType("video");
      } else {
        setMediaType("image");
      }
      const reader = new FileReader();
      reader.onloadend = () => setPreview(reader.result as string);
      reader.readAsDataURL(selectedFile);
      setSelectedFilter(0);
    }
  };

  const applyFilterAndGetBlob = (): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      if (!preview) return reject("No image");
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const canvas = canvasRef.current || document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d")!;
        ctx.filter = FILTERS[selectedFilter].css || "none";
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((blob) => blob ? resolve(blob) : reject("Failed"), "image/jpeg", 0.9);
      };
      img.src = preview;
    });
  };

  const runSafetyCheck = async (imageUrl: string | undefined, path: string) => {
    const { data, error } = await supabase.functions.invoke("post-safety-check", { body: { caption, imageUrl } });
    // Moderation is best-effort: if the checker is unavailable, don't block posting.
    if (!error && data && data.safe === false) {
      await mediaStorage.from("posts").remove([path]);
      throw new Error(data.reason || "This post looks like it breaks our community guidelines.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const options = pollOn ? pollOptions.map((o) => o.trim()).filter(Boolean) : [];
    if (!file && pollOn && options.length < 2) return toast.error("A poll needs at least two options");
    if (!file && !caption.trim() && !pollOn) return toast.error("Add a photo, video or some text");
    let scheduledFor: Date | null = null;
    if (scheduleOn && canSchedule) {
      scheduledFor = new Date(scheduleAt);
      const ahead = scheduledFor.getTime() - Date.now();
      if (Number.isNaN(ahead) || ahead < 5 * 60 * 1000) return toast.error("Pick a time at least 5 minutes from now");
      if (ahead > SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000) return toast.error(`You can schedule up to ${SCHEDULE_MAX_DAYS} days ahead`);
    }
    const extra = {
      feeling: feeling.trim() || null, location: location.trim() || null, poll_options: options.length >= 2 ? options : null, music,
      ...(scheduledFor ? { created_at: scheduledFor.toISOString() } : {}),
    };
    setLoading(true);
    try {
      if (!file) {
        const { data: safety, error: safetyError } = await supabase.functions.invoke("post-safety-check", { body: { caption: [caption, ...options].join("\n") } });
        if (!safetyError && safety && safety.safe === false) throw new Error(safety.reason || "This post looks like it breaks our community guidelines.");
        const { error: insertError } = await db.from("posts").insert({ user_id: user.id, media_type: "image", caption, audience, ...extra });
        if (insertError) throw insertError;
      } else if (mediaType === "video") {
        const toastId = toast.loading("Optimising video…");
        const video = await compressVideo(file, (p) => toast.loading(`Optimising video… ${Math.round(p * 100)}%`, { id: toastId }), { hd: level >= 2 });
        toast.dismiss(toastId);
        const fileName = `${user.id}/${crypto.randomUUID()}.${video.ext}`;
        const { error: uploadError } = await mediaStorage.from("posts").upload(fileName, video.file, { contentType: video.contentType });
        if (uploadError) throw uploadError;
        const { data: urlData } = mediaStorage.from("posts").getPublicUrl(fileName);
        await runSafetyCheck(undefined, fileName);
        const { error: insertError } = await db.from("posts").insert({ ...extra,
          user_id: user.id,
          image_url: urlData.publicUrl,
          video_url: urlData.publicUrl,
          media_type: "video",
          caption,
          audience,
        });
        if (insertError) throw insertError;
      } else {
        const blob = selectedFilter > 0 ? await applyFilterAndGetBlob() : file;
        const fileName = `${user.id}/${crypto.randomUUID()}.jpg`;
        const { error: uploadError } = await mediaStorage.from("posts").upload(fileName, blob);
        if (uploadError) throw uploadError;
        const { data: urlData } = mediaStorage.from("posts").getPublicUrl(fileName);
        await runSafetyCheck(urlData.publicUrl, fileName);
        const { error: insertError } = await db.from("posts").insert({ ...extra,
          user_id: user.id,
          image_url: urlData.publicUrl,
          media_type: "image",
          caption,
          audience,
        });
        if (insertError) throw insertError;
      }
      if (scheduledFor) {
        toast.success(`Post scheduled for ${format(scheduledFor, "PPp")}`);
        navigate(`/profile/${user.id}`);
        return;
      }
      const mentioned = Array.from(new Set((caption.match(/@[A-Za-z0-9_.]{2,30}/g) ?? []).map((m) => m.slice(1).toLowerCase()))).slice(0, 10);
      if (mentioned.length) {
        const { data: people } = await db.from("profiles").select("id, username").in("username", mentioned);
        const rows = ((people ?? []) as { id: string }[]).filter((person) => person.id !== user.id)
          .map((person) => ({ user_id: person.id, from_user_id: user.id, type: "mention", title: "You were mentioned", body: caption.substring(0, 100) }));
        if (rows.length) await db.from("notifications").insert(rows);
      }
      toast.success("Post created successfully!");
      navigate("/home");
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Could not create post");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-2xl">
        <Card className="shadow-elevated">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-2xl">Create New Post</CardTitle>
            <Button type="button" size="sm" variant="secondary" onClick={() => navigate("/camera")} className="gap-1">
              <CameraIcon className="h-4 w-4" /> Camera
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-4">
                <label
                  htmlFor="file-upload"
                  className="flex flex-col items-center justify-center w-full h-64 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 transition-colors overflow-hidden"
                >
                  {preview ? (
                    mediaType === "video" ? (
                      <video src={preview} className="w-full h-full object-cover rounded-lg" controls muted />
                    ) : (
                      <img
                        src={preview}
                        alt="Preview"
                        className="w-full h-full object-cover rounded-lg"
                        style={{ filter: FILTERS[selectedFilter].css || "none" }}
                      />
                    )
                  ) : (
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                      <Upload className="h-12 w-12 text-muted-foreground mb-3" />
                      <p className="text-sm text-muted-foreground">Upload image or video</p>
                    </div>
                  )}
                  <Input id="file-upload" type="file" accept="image/*,video/*" className="hidden" onChange={handleFileChange} />
                </label>

                {preview && mediaType === "image" && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-muted-foreground">Filters</p>
                    <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                      {FILTERS.map((filter, i) => (
                        <button
                          key={filter.name}
                          type="button"
                          onClick={() => setSelectedFilter(i)}
                          className={`flex-shrink-0 flex flex-col items-center gap-1 ${selectedFilter === i ? "ring-2 ring-primary rounded-lg" : ""}`}
                        >
                          <div className="w-16 h-16 rounded-lg overflow-hidden">
                            <img src={preview} alt={filter.name} className="w-full h-full object-cover" style={{ filter: filter.css || "none" }} />
                          </div>
                          <span className="text-xs text-muted-foreground">{filter.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <Textarea placeholder="Write a caption..." value={caption} onChange={(e) => setCaption(e.target.value)} rows={4} className="resize-none" />
                <MusicPicker value={music} onChange={setMusic} />

                <div className="grid grid-cols-2 gap-2">
                  <Input value={feeling} onChange={(e) => setFeeling(e.target.value)} maxLength={60} placeholder="😊 Feeling… (optional)" aria-label="Feeling" />
                  <Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="📍 Location (optional)" aria-label="Location" />
                </div>
                <p className="text-xs text-muted-foreground">Tip: use #hashtags and @username mentions in your caption.</p>

                <div className="space-y-2 rounded-lg border border-white/10 p-3">
                  <label className="flex items-center justify-between text-sm font-medium">
                    Add a poll
                    <input type="checkbox" checked={pollOn} onChange={(e) => setPollOn(e.target.checked)} aria-label="Add a poll" />
                  </label>
                  {pollOn && (
                    <div className="space-y-2">
                      {pollOptions.map((option, i) => (
                        <Input key={i} value={option} maxLength={80} placeholder={`Option ${i + 1}`} onChange={(e) => setPollOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))} />
                      ))}
                      {pollOptions.length < 6 && <Button type="button" size="sm" variant="secondary" onClick={() => setPollOptions((prev) => [...prev, ""])}>+ Add option</Button>}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">Who can see this post?</p>
                  <Select value={audience} onValueChange={(value) => setAudience(value as PostAudience)}>
                    <SelectTrigger aria-label="Post audience">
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
              </div>

              <div className="space-y-2 rounded-lg border border-white/10 p-3">
                {canSchedule ? (
                  <>
                    <label className="flex items-center justify-between text-sm font-medium">
                      <span className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Schedule for later</span>
                      <input type="checkbox" checked={scheduleOn} onChange={(e) => setScheduleOn(e.target.checked)} aria-label="Schedule for later" />
                    </label>
                    {scheduleOn && (
                      <div className="space-y-1">
                        <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} aria-label="Publish at"
                          min={toLocalInput(new Date(Date.now() + 5 * 60 * 1000))}
                          max={toLocalInput(new Date(Date.now() + SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000))} />
                        <p className="text-xs text-muted-foreground">Only you can see it until then. Mentions don't notify people for scheduled posts.</p>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CalendarClock className="h-4 w-4" />
                    <span>Schedule posts up to 30 days ahead with <Link to="/premium" className="text-primary underline">Premium Pro</Link>.</span>
                  </p>
                )}
              </div>

              <Button type="submit" disabled={loading || (!file && !caption.trim() && !pollOn)} className="w-full bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)] hover:opacity-90 transition-opacity">
                {loading ? (<><Loader2 className="mr-2 h-4 w-4 animate-spin" />{scheduleOn && canSchedule ? "Scheduling..." : "Posting..."}</>) : scheduleOn && canSchedule ? "Schedule Post" : "Share Post"}
              </Button>
            </form>
            <canvas ref={canvasRef} className="hidden" />
          </CardContent>
        </Card>
      </main>
      <PrimeAI />
      <BottomNav />
    </div>
  );
};

export default Create;
