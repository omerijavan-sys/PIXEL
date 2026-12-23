export type MediaBucket = "posts" | "reels" | "avatars";

/** Where a stored media link points: the media Worker, or older files in Supabase Storage. */
export function mediaLocation(url: string, workerBase: string) {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const worker = url.startsWith(`${workerBase}/m/`);
  const match = path.match(worker
    ? /^\/m\/(posts|reels|avatars)\/(.+)$/
    : /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/(posts|reels|avatars)\/(.+)$/);
  return match ? { store: worker ? "worker" as const : "supabase" as const, bucket: match[1] as MediaBucket, path: match[2] } : null;
}
