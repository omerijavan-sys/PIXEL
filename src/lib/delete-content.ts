import { db } from "@/lib/db";
import { MEDIA_BASE, mediaStorage } from "@/lib/media-storage";
import { mediaLocation } from "@/lib/media-location";
import { supabase } from "@/integrations/supabase/client";

/** Deletes something of your own, then takes its photo or video offline. */
export async function deleteMyContent(type: "post" | "reel" | "story" | "listing" | "message" | "group_message" | "group_post" | "page_post" | "event" | "live_replay", id: string) {
  const { data, error } = await db.rpc("delete_my_content", { _type: type, _id: id });
  if (error) throw error;
  await Promise.all(((data ?? []) as string[]).map(async (url) => {
    const file = mediaLocation(url, MEDIA_BASE);
    if (!file) return;
    const remove = () => (file.store === "worker" ? mediaStorage : supabase.storage).from(file.bucket).remove([file.path]);
    // The content itself is already gone, so a file that won't go is logged rather than shown as a failure.
    const failed = (await remove()).error && (await remove()).error;
    if (failed) console.error("[media] Could not remove the file", failed);
  }));
}
