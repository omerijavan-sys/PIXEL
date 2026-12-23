import { db } from "@/lib/db";
import { MEDIA_BASE, mediaStorage } from "@/lib/media-storage";
import { mediaLocation, type MediaBucket } from "@/lib/media-location";
import { disablePush } from "@/lib/push";
import { supabase } from "@/integrations/supabase/client";

export interface AccountStatus {
  deleted: boolean;
  deactivated?: boolean;
  has_birth_date: boolean;
  terms_accepted: boolean;
  too_young: boolean;
  suspension: { reason: string; until: string | null } | null;
  appeal: "pending" | "accepted" | "declined" | null;
}

export async function downloadMyData() {
  const { data, error } = await db.rpc("export_my_data");
  if (error) throw error;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `pixel-data-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Hides or shows the account. While hidden, this device gets no notifications. */
export async function setDeactivated(deactivated: boolean) {
  const { error } = await db.rpc("set_deactivated", { _deactivated: deactivated });
  if (error) throw error;
  if (deactivated) await disablePush().catch(() => undefined);
}

/** Files directly in a folder and one level down, which is as deep as uploads go. */
async function storedFiles(bucket: MediaBucket, folder: string, depth = 1): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: 100, offset });
    if (error) throw error;
    for (const entry of data) {
      const path = `${folder}/${entry.name}`;
      if (entry.id) files.push(path);
      else if (depth > 0) files.push(...await storedFiles(bucket, path, depth - 1));
    }
    if (data.length < 100) return files;
  }
}

/** Deletes files first: afterwards nothing would remember where they are. */
export async function deleteMyAccount(userId: string) {
  const { data: urls, error: urlsError } = await db.rpc("my_media_urls");
  if (urlsError) throw urlsError;
  const buckets: MediaBucket[] = ["posts", "reels", "avatars"];
  await Promise.all(buckets.map(async (bucket) => {
    const linked = ((urls ?? []) as string[]).map((url) => mediaLocation(url, MEDIA_BASE)).filter((file) => file?.bucket === bucket);
    const onWorker = linked.filter((file) => file!.store === "worker").map((file) => file!.path);
    const { error: workerError } = await mediaStorage.from(bucket).remove(onWorker);
    if (workerError) throw workerError;
    const stored = await storedFiles(bucket, userId);
    for (let i = 0; i < stored.length; i += 100) {
      const { error } = await supabase.storage.from(bucket).remove(stored.slice(i, i + 100));
      if (error) throw error;
    }
  }));
  await disablePush().catch(() => undefined);
  const { error } = await db.rpc("delete_my_account");
  if (error) throw error;
  localStorage.removeItem("ai_chats");
  localStorage.removeItem(`portfolio_${userId}`);
  // Only this device: the login is shared with Primegram X.
  await supabase.auth.signOut({ scope: "local" });
}
