import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ImagePlus, Loader2, Music, Upload } from "lucide-react";
import { toast } from "sonner";
import { db, errMessage } from "@/lib/db";
import { shrinkPhoto } from "@/lib/lite";
import { MAX_SONG_BYTES, SONG_ACCEPT, SONG_GENRES, genreLabel, songExtension, uploadSong, type PixelSong } from "@/lib/songs";
import { tr, trRich } from "@/lib/i18n";
import { Link } from "react-router-dom";

/** Lets an artist put one of their own songs on PIXEL. */
export function SongUpload({ userId, open, onOpenChange, onUploaded }: {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded: (song: PixelSong) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [cover, setCover] = useState<Blob | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [genre, setGenre] = useState("");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  // The artist name starts as the person's own name.
  useEffect(() => {
    if (!open) return;
    void db.from("profiles").select("full_name, username").eq("id", userId).maybeSingle().then(({ data }) => {
      const me = data as { full_name?: string | null; username?: string | null } | null;
      setArtist((a) => a || (me?.full_name || me?.username || "").slice(0, 80));
    });
  }, [open, userId]);

  useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl); }, [coverUrl]);

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (!songExtension(f)) { toast.error(tr("Choose an MP3, M4A, AAC, OGG, WAV or FLAC file.")); return; }
    if (f.size > MAX_SONG_BYTES) { toast.error(tr("Songs can be up to 30 MB.")); return; }
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 120));
  };

  const pickCover = async (f: File | undefined) => {
    if (!f || !f.type.startsWith("image/")) return;
    const small = await shrinkPhoto(f, 800, 0.85);
    setCover(small);
    setCoverUrl(URL.createObjectURL(small));
  };

  const reset = () => {
    setFile(null); setCover(null); setCoverUrl(null); setTitle(""); setGenre(""); setRights(false);
  };

  const send = async () => {
    if (!file || !title.trim() || !artist.trim() || !rights) return;
    setBusy(true);
    try {
      const song = await uploadSong(userId, { file, cover, title, artist, genre: genre || null });
      toast.success(tr("\"{title}\" is on PIXEL", { title: song.title }));
      onUploaded(song);
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(errMessage(e, tr("Couldn't upload the song. Try again.")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Upload a song")}</DialogTitle>
          <DialogDescription>{tr("Share your own music. Songs on PIXEL keep playing when people close the app.")}</DialogDescription>
        </DialogHeader>

        <input ref={fileInput} type="file" accept={SONG_ACCEPT} className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
        <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void pickCover(e.target.files?.[0])} />

        <div className="flex gap-3">
          <button type="button" onClick={() => coverInput.current?.click()} aria-label={tr("Choose cover art")}
            className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-muted/40 hover:bg-muted">
            {coverUrl ? <img src={coverUrl} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-7 w-7 text-muted-foreground" />}
          </button>
          <div className="min-w-0 flex-1 space-y-2">
            <Button type="button" variant="outline" className="w-full justify-start" onClick={() => fileInput.current?.click()}>
              <Music className="me-2 h-4 w-4 shrink-0" />
              <span className="truncate">{file ? file.name : tr("Choose the song")}</span>
            </Button>
            <p className="text-xs text-muted-foreground">{tr("MP3, M4A, AAC, OGG, WAV or FLAC, up to 30 MB and 20 minutes. Cover art is optional.")}</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="song-title">{tr("Song title")}</Label>
          <Input id="song-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="song-artist">{tr("Artist name")}</Label>
          <Input id="song-artist" value={artist} maxLength={80} onChange={(e) => setArtist(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="song-genre">{tr("Genre")}</Label>
          <select id="song-genre" value={genre} onChange={(e) => setGenre(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
            <option value="">{tr("Choose a genre (optional)")}</option>
            {SONG_GENRES.map((g) => <option key={g} value={g}>{genreLabel(g)}</option>)}
          </select>
        </div>

        <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
          <Checkbox checked={rights} onCheckedChange={(v) => setRights(v === true)} className="mt-0.5" />
          <span>
            {trRich("I made this song or have the rights to share it, and it follows the <rules>Community Rules</rules>. Songs that use other people's work without permission are removed.", {
              rules: (text) => <Link to="/community-rules" className="text-primary underline" target="_blank">{text}</Link>,
            })}
          </span>
        </label>

        <Button className="w-full" disabled={busy || !file || !title.trim() || !artist.trim() || !rights} onClick={() => void send()}>
          {busy ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Upload className="me-2 h-4 w-4" />}
          {busy ? tr("Uploading…") : tr("Upload")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
