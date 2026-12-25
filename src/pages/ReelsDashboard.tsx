import { useMyLevel } from "@/hooks/useMyLevel";
import { mediaStorage } from "@/lib/media-storage";
import { useState } from "react";
import { MusicPicker } from "@/components/MusicPicker";
import { MediaEditor, type EditorResult } from "@/components/MediaEditor";
import type { Edits } from "@/lib/media-edit";
import type { PostMusic } from "@/lib/music";
import { compressVideo } from "@/lib/compress-video";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { SeriesPicker } from "@/components/SeriesPicker";
import { pickIsReady, seriesFor, type SeriesPick } from "@/lib/series";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Upload, Loader2, Video, Play, Wand2 } from "lucide-react";
import { tr, trText } from "@/lib/i18n";

const ReelsDashboard = () => {
  const { user } = useAuth();
  const { level } = useMyLevel();
  const navigate = useNavigate();
  const [caption, setCaption] = useState("");
  const [music, setMusic] = useState<PostMusic | null>(null);
  const [series, setSeries] = useState<SeriesPick>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [original, setOriginal] = useState<File | null>(null);
  const [edits, setEdits] = useState<Edits | undefined>(undefined);
  const [edited, setEdited] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const handleEdited = (r: EditorResult) => {
    setFile(r.file);
    setEdited(r.edited);
    setEdits(r.edits);
    setPreview((old) => { if (old?.startsWith("blob:")) URL.revokeObjectURL(old); return URL.createObjectURL(r.file); });
    setEditorOpen(false);
  };

  const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB
  const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      if (!selectedFile.type.startsWith("video/") || !ALLOWED_VIDEO_TYPES.includes(selectedFile.type)) {
        toast.error(tr("Please select a valid video file (MP4, MOV, WebM)"));
        return;
      }
      if (selectedFile.size > MAX_FILE_SIZE) {
        toast.error(tr("Video too large. Maximum size is 100MB."));
        return;
      }
      setOriginal(selectedFile);
      setEdits(undefined);
      setEditorOpen(true);
    }
    e.target.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !user) return;
    if (!pickIsReady(series)) return void toast.error(tr("Give the series a name"));

    setLoading(true);
    try {
      let video: { file: Blob; ext: string; contentType: string };
      if (edited) {
        video = { file, ext: file.name.split(".").pop() || "mp4", contentType: file.type || "video/mp4" };
      } else {
        const toastId = toast.loading(tr("Optimising video…"));
        video = await compressVideo(file, (p) => toast.loading(tr("Optimising video… {round}%", { round: Math.round(p * 100) }), { id: toastId }), { hd: level >= 2 });
        toast.dismiss(toastId);
      }
      const fileName = `${user.id}/${crypto.randomUUID()}.${video.ext}`;

      const { error: uploadError } = await mediaStorage
        .from("reels")
        .upload(fileName, video.file, { contentType: video.contentType });

      if (uploadError) throw uploadError;

      const { data: urlData } = mediaStorage
        .from("reels")
        .getPublicUrl(fileName);

      const seriesId = await seriesFor(user.id, series);
      if (seriesId) setSeries({ id: seriesId }); // so a second try doesn't start it again
      const { error: insertError } = await supabase.from("reels").insert({
        user_id: user.id,
        video_url: urlData.publicUrl,
        caption,
        music,
        series_id: seriesId,
      } as never);

      if (insertError) throw insertError;

      toast.success(tr("Reel uploaded successfully!"));
      navigate("/reels");
    } catch (error: any) {
      toast.error(trText(error.message));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-4xl">
        <div className="grid md:grid-cols-2 gap-6">
          {/* Upload Form */}
          <Card className="shadow-elevated">
            <CardHeader>
              <CardTitle className="text-2xl flex items-center gap-2">
                <Video className="h-6 w-6 text-primary" />
                {tr("Create Reel")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="space-y-4">
                  <label
                    htmlFor="video-upload"
                    className="flex flex-col items-center justify-center w-full h-64 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 transition-colors overflow-hidden"
                  >
                    {preview ? (
                      <div className="relative w-full h-full">
                        <video
                          src={preview}
                          className="w-full h-full object-cover"
                          controls
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center pt-5 pb-6">
                        <Upload className="h-12 w-12 text-muted-foreground mb-3" />
                        <p className="text-sm text-muted-foreground text-center">
                          {tr("Click to upload video")}
                          <br />
                          <span className="text-xs">{tr("MP4, MOV, AVI (max 100MB)")}</span>
                        </p>
                      </div>
                    )}
                    <Input
                      id="video-upload"
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </label>
                  {preview && original && (
                    <Button type="button" size="sm" variant="secondary" className="gap-1" onClick={() => setEditorOpen(true)}>
                      <Wand2 className="h-4 w-4" /> {tr("Edit video")}
                    </Button>
                  )}

                  <Textarea
                    placeholder={tr("Write a caption for your reel...")}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    rows={4}
                    className="resize-none"
                  />
                  <MusicPicker value={music} onChange={setMusic} />
                  <SeriesPicker value={series} onChange={setSeries} />
                </div>

                <Button
                  type="submit"
                  disabled={!file || loading}
                  className="w-full bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] hover:opacity-90 transition-opacity"
                >
                  {loading ? (
                    <>
                      <Loader2 className="me-2 h-4 w-4 animate-spin" />
                      {tr("Uploading...")}
                    </>
                  ) : (
                    tr("Upload Reel")
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Tips & Stats */}
          <div className="space-y-6">
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="text-lg">{tr("Tips for Great Reels")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-start gap-3">
                  <div className="bg-primary/10 p-2 rounded-lg">
                    <Play className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="font-semibold">{tr("Vertical Format")}</p>
                    <p className="text-muted-foreground">
                      {tr("9:16 aspect ratio works best for mobile viewing")}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="bg-primary/10 p-2 rounded-lg">
                    <Video className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="font-semibold">{tr("Short & Sweet")}</p>
                    <p className="text-muted-foreground">
                      {tr("15-30 seconds gets the best engagement")}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="bg-primary/10 p-2 rounded-lg">
                    <Upload className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="font-semibold">{tr("High Quality")}</p>
                    <p className="text-muted-foreground">
                      {tr("Use good lighting and clear audio")}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="text-lg">{tr("Your Stats")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">{tr("Total Reels")}</span>
                  <span className="font-bold text-2xl">0</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">{tr("Total Views")}</span>
                  <span className="font-bold text-2xl">0</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">{tr("Avg. Views")}</span>
                  <span className="font-bold text-2xl">-</span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
      {editorOpen && original && (
        <MediaEditor file={original} kind="video" initial={edits} music={music} onMusic={setMusic} hd={level >= 2}
          onDone={handleEdited} onCancel={() => setEditorOpen(false)} />
      )}
    </div>
  );
};

export default ReelsDashboard;
