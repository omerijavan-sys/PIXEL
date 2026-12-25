import { uploadMedia } from "@/lib/db";
import { mediaLocation } from "@/lib/media-location";
import { MEDIA_BASE, mediaStorage } from "@/lib/media-storage";
import { photoForUpload } from "@/lib/media-edit";

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
export const MAX_PHOTO_BYTES = 50 * 1024 * 1024;

/** Takes photos offline that were uploaded for something that was never saved. */
export function removeUploads(urls: string[]) {
  const paths = urls.flatMap((url) => mediaLocation(url, MEDIA_BASE)?.path ?? []);
  if (paths.length) void mediaStorage.from("posts").remove(paths);
}

/** Re-encodes each photo, which drops the camera's location details, and uploads them in order. All or none. */
export async function uploadPhotos(userId: string, files: File[]): Promise<string[]> {
  const urls: string[] = [];
  try {
    for (const file of files) {
      const photo = await photoForUpload(file);
      urls.push(await uploadMedia(userId, photo, photo.type === "image/gif" ? "gif" : "jpg"));
    }
    return urls;
  } catch (error) {
    removeUploads(urls);
    throw error;
  }
}

/** Uploads the photos, then saves what they are for. If the database refuses it, the photos come down again. */
export async function withPhotos<T extends { error: unknown }>(userId: string, files: File[], save: (urls: string[]) => PromiseLike<T>): Promise<T> {
  const urls = await uploadPhotos(userId, files);
  const result = await save(urls);
  // Without a code the connection dropped, so it may have been saved after all.
  if ((result.error as { code?: string } | null)?.code) removeUploads(urls);
  return result;
}
