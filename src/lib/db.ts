import { mediaStorage } from "@/lib/media-storage";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

/**
 * Client for tables added after the generated types were last refreshed.
 * Row shapes are declared next to each page that uses them.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as unknown as SupabaseClient<any>;

export const errMessage = (error: unknown, fallback = "Something went wrong") =>
  typeof error === "object" && error && "message" in error && typeof (error as { message: unknown }).message === "string"
    ? (error as { message: string }).message
    : fallback;

/** Uploads to the private `posts` bucket and returns the stored URL the media components can sign. */
export async function uploadMedia(userId: string, file: File | Blob, ext: string) {
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await mediaStorage.from("posts").upload(path, file);
  if (error) throw error;
  return mediaStorage.from("posts").getPublicUrl(path).data.publicUrl;
}
