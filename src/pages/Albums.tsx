import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { tr } from "@/lib/i18n";

interface Album { id: string; owner_id: string; title: string }
interface Photo { id: string; image_url: string | null }

export default function Albums() {
  const { user } = useAuth();
  const { userId } = useParams();
  const ownerId = userId ?? user?.id;
  const isMine = ownerId === user?.id;
  const [albums, setAlbums] = useState<Album[]>([]);
  const [photos, setPhotos] = useState<Record<string, Photo[]>>({});
  const [myPhotos, setMyPhotos] = useState<Photo[]>([]);
  const [title, setTitle] = useState("");
  const [picking, setPicking] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ownerId) return;
    const { data: a } = await db.from("albums").select("id, owner_id, title").eq("owner_id", ownerId).order("created_at", { ascending: false });
    const list = (a ?? []) as Album[];
    setAlbums(list);
    const entries = await Promise.all(list.map(async (al) => {
      const { data } = await db.from("album_posts").select("posts:post_id (id, image_url)").eq("album_id", al.id);
      return [al.id, ((data ?? []) as unknown as { posts: Photo | null }[]).flatMap((r) => (r.posts ? [r.posts] : []))] as const;
    }));
    setPhotos(Object.fromEntries(entries));
  }, [ownerId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!isMine || !user) return;
    void db.from("posts").select("id, image_url").eq("user_id", user.id).not("image_url", "is", null).order("created_at", { ascending: false }).limit(60)
      .then(({ data }) => setMyPhotos((data ?? []) as Photo[]));
  }, [isMine, user]);

  const create = async () => {
    if (!user || !title.trim()) return;
    const { error } = await db.from("albums").insert({ owner_id: user.id, title: title.trim() });
    if (error) return toast.error(errMessage(error));
    setTitle(""); void load();
  };
  const addPhoto = async (albumId: string, postId: string) => {
    const { error } = await db.from("album_posts").insert({ album_id: albumId, post_id: postId });
    if (error) return toast.error(error.code === "23505" ? tr("Already in this album") : errMessage(error));
    void load();
  };

  return (
    <PageLayout title={tr("Photo albums")} subtitle={isMine ? tr("Organise your photos into albums") : undefined}>
      {isMine && (
        <div className="flex gap-2"><Input placeholder={tr("New album name")} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Button onClick={() => void create()} className="gap-1"><Plus className="h-4 w-4" />{tr("Create")}</Button></div>
      )}
      {albums.length === 0 && <Empty>{tr("No albums yet.")}</Empty>}
      {albums.map((al) => (
        <Card key={al.id} className="space-y-2 p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{al.title} <span className="text-xs font-normal text-muted-foreground">({photos[al.id]?.length ?? 0})</span></h2>
            {isMine && <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPicking(picking === al.id ? null : al.id)}>{tr("Add photos")}</Button>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => { await db.from("albums").delete().eq("id", al.id); void load(); }}>{tr("Delete")}</Button>
            </div>}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(photos[al.id] ?? []).map((p) => p.image_url && <ProtectedImage key={p.id} src={p.image_url} bucket="posts" alt="" className="aspect-square w-full rounded object-cover" />)}
          </div>
          {picking === al.id && (
            <div className="grid max-h-60 grid-cols-4 gap-1 overflow-y-auto rounded border border-white/10 p-1">
              {myPhotos.map((p) => p.image_url && (
                <button key={p.id} onClick={() => void addPhoto(al.id, p.id)} aria-label={tr("Add this photo")}><ProtectedImage src={p.image_url} bucket="posts" alt="" className="aspect-square w-full rounded object-cover" /></button>
              ))}
            </div>
          )}
        </Card>
      ))}
    </PageLayout>
  );
}
