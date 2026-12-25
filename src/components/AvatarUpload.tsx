import { mediaStorage } from "@/lib/media-storage";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PhotoCropper } from "@/components/PhotoCropper";
import { tr } from "@/lib/i18n";

interface AvatarUploadProps {
  userId: string;
  currentAvatarUrl: string | null;
  username: string;
  onUploadComplete: () => void;
}

export const AvatarUpload = ({ userId, currentAvatarUrl, username, onUploadComplete }: AvatarUploadProps) => {
  const [uploading, setUploading] = useState(false);
  const [picked, setPicked] = useState<File | null>(null);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return void toast.error(tr("Photo too large. Maximum size is 20MB."));
    if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)) return void toast.error(tr("Invalid file type. Please upload an image."));
    setPicked(file);
  };

  /** Uploads the part of the photo chosen in the cropper. */
  const upload = async (blob: Blob) => {
    setUploading(true);
    try {
      const filePath = `${userId}/${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await mediaStorage.from("avatars").upload(filePath, blob, { contentType: "image/jpeg", upsert: true });
      if (uploadError) throw uploadError;
      const { data: { publicUrl } } = mediaStorage.from("avatars").getPublicUrl(filePath);
      const { error: updateError } = await supabase.from("profiles").update({ avatar_url: publicUrl }).eq("id", userId);
      if (updateError) throw updateError;
      setPicked(null);
      toast.success(tr("Profile picture updated!"));
      onUploadComplete();
    } catch (error: unknown) {
      throw error instanceof Error ? error : new Error(tr("Failed to upload avatar"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="relative inline-block">
      <Avatar className="h-32 w-32">
        <AvatarImage src={currentAvatarUrl || undefined} />
        <AvatarFallback className="text-3xl">
          {username.charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      
      <label
        htmlFor="avatar-upload"
        className="absolute bottom-0 right-0 bg-primary text-primary-foreground rounded-full p-2 cursor-pointer hover:bg-primary/90 transition-colors"
      >
        {uploading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <Camera className="h-5 w-5" />
        )}
      </label>
      
      <input
        id="avatar-upload"
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        disabled={uploading}
        className="hidden"
      />
      {picked && (
        <PhotoCropper file={picked} shape="circle" aspect={1} outputWidth={640} title={tr("Profile picture")}
          onDone={upload} onCancel={() => setPicked(null)} />
      )}
    </div>
  );
};
