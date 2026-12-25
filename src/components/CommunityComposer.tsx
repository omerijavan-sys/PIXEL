import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PhotoPicker } from "@/components/PhotoPicker";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_COMMUNITY_PHOTOS } from "@/lib/community";
import { errMessage } from "@/lib/db";
import { withPhotos } from "@/lib/upload-photos";
import { tr } from "@/lib/i18n";

/** Writes a post for a group or a Page, with photos if you like. */
export function CommunityComposer({ userId, placeholder, label, button, maxLength, avatar, save }: {
  userId: string; placeholder: string; label: string; button: string; maxLength: number; avatar?: ReactNode;
  save: (post: { body: string; photos: string[] | null }) => PromiseLike<{ error: unknown }>;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const publish = async () => {
    if (saving || (!text.trim() && !files.length)) return;
    setSaving(true);
    try {
      const { error } = await withPhotos(userId, files, (urls) => save({ body: text.trim(), photos: urls.length ? urls : null }));
      if (error) throw error;
      setText("");
      setFiles([]);
    } catch (error) {
      console.error("[community] Could not publish", error);
      toast.error(errMessage(error, tr("Could not publish the post.")));
    } finally { setSaving(false); }
  };
  const left = maxLength - text.length;
  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        {avatar}
        <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={maxLength} placeholder={placeholder} aria-label={label} className="min-h-[80px] flex-1 resize-none" />
      </div>
      <PhotoPicker files={files} onChange={setFiles} max={MAX_COMMUNITY_PHOTOS} disabled={saving} />
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{left < 500 && tr("{value} characters left", { value: left })}</span>
        <Button onClick={() => void publish()} disabled={saving || (!text.trim() && !files.length)}>{saving ? <Loader2 className="h-4 w-4 animate-spin" aria-label={tr("Publishing…")} /> : button}</Button>
      </div>
    </div>
  );
}
