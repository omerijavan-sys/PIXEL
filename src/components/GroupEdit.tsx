import { useEffect, useMemo, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { GroupFace } from "@/components/ChatExtras";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ChatGroup } from "@/lib/chat-groups";
import { db, errMessage } from "@/lib/db";
import { photoForUpload } from "@/lib/media-edit";
import { mediaStorage } from "@/lib/media-storage";
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from "@/lib/upload-photos";
import { tr } from "@/lib/i18n";

/** A group's photo, name and description. Only its owner can change them. */
export function GroupEdit({ group, userId, onDone, onCancel }: { group: ChatGroup; userId: string; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState(group.name);
  const [about, setAbout] = useState(group.description ?? "");
  const [photo, setPhoto] = useState<File | "remove" | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => (photo instanceof File ? URL.createObjectURL(photo) : photo ? null : group.avatar_url), [photo, group.avatar_url]);
  useEffect(() => () => { if (shown?.startsWith("blob:")) URL.revokeObjectURL(shown); }, [shown]);

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) return void toast.error(tr("Choose a JPG, PNG, GIF or WebP photo under 50MB"));
    setPhoto(file);
  };
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const files = mediaStorage.from("posts");
    let path: string | null = null;
    try {
      let url = photo === "remove" ? null : group.avatar_url ?? null;
      if (photo instanceof File) {
        const clean = await photoForUpload(photo);
        path = `${userId}/groups/${crypto.randomUUID()}.${clean.type === "image/gif" ? "gif" : "jpg"}`;
        const { error } = await files.upload(path, clean, { contentType: clean.type });
        if (error) throw error;
        url = files.getPublicUrl(path).data.publicUrl;
      }
      const { error } = await db.rpc("update_chat_group", { _group: group.id, _name: name, _about: about, _photo: url });
      if (error) {
        // Without a code the connection dropped, so it may have been saved after all.
        if (path && error.code) void files.remove([path]);
        throw error;
      }
      toast.success(tr("Group updated"));
      onDone();
    } catch (error) {
      console.error("[groups] Could not change the group", error);
      toast.error(errMessage(error, tr("That didn't work. Try again.")));
    }
    setBusy(false);
  };

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="flex items-center gap-4">
        <GroupFace url={shown} className="h-20 w-20" />
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Camera className="mr-1.5 h-4 w-4" />{shown ? tr("Change photo") : tr("Add photo")}</Button>
          {shown && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setPhoto(group.avatar_url ? "remove" : null)}>{tr("Remove photo")}</Button>}
        </div>
        <input ref={input} type="file" accept={PHOTO_TYPES.join(",")} className="hidden" aria-label={tr("Group photo")} onChange={pick} />
      </div>
      <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder={tr("Group name")} aria-label={tr("Group name")} />
      <Textarea value={about} onChange={(event) => setAbout(event.target.value)} maxLength={300} rows={3} placeholder={tr("What is this group about?")} aria-label={tr("Group description")} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{tr("Cancel")}</Button>
        <Button type="submit" disabled={busy || !name.trim()}>{busy ? tr("Saving…") : tr("Save")}</Button>
      </div>
    </form>
  );
}
