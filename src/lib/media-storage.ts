import { supabase } from "@/integrations/supabase/client";
import { tr } from "@/lib/i18n";

/**
 * PIXEL media lives in Primegram's Cloudflare R2 bucket (under `pixel/`), served and written
 * through the `pixel-media` Worker. Same call shape as supabase.storage.from(bucket).
 */
export const MEDIA_BASE = (import.meta.env.VITE_PIXEL_MEDIA_URL as string | undefined) || "https://pixel-media.omerijavan.workers.dev";

const objectUrl = (bucket: string, path: string) =>
  `${MEDIA_BASE}/m/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const mediaStorage = {
  from(bucket: "posts" | "reels" | "avatars") {
    return {
      async upload(path: string, body: Blob | File, opts?: { contentType?: string; upsert?: boolean }) {
        try {
          const res = await fetch(objectUrl(bucket, path), {
            method: "PUT",
            headers: { ...(await authHeader()), "Content-Type": opts?.contentType || body.type || "application/octet-stream" },
            body,
          });
          if (!res.ok) {
            const detail = await res.json().catch(() => ({}));
            return { data: null, error: new Error((detail as { error?: string }).error || tr("Upload failed ({status})", { status: res.status })) };
          }
          return { data: { path }, error: null };
        } catch (e) {
          return { data: null, error: e instanceof Error ? e : new Error(tr("Upload failed")) };
        }
      },
      getPublicUrl(path: string) {
        return { data: { publicUrl: objectUrl(bucket, path) } };
      },
      async remove(paths: string[]) {
        try {
          const headers = await authHeader();
          for (let i = 0; i < paths.length; i += 20) {
            const responses = await Promise.all(paths.slice(i, i + 20).map((p) => fetch(objectUrl(bucket, p), { method: "DELETE", headers })));
            const failed = responses.find((res) => !res.ok);
            if (failed) throw new Error(tr("Delete failed ({status})", { status: failed.status }));
          }
          return { data: null, error: null };
        } catch (e) {
          return { data: null, error: e instanceof Error ? e : new Error(tr("Delete failed")) };
        }
      },
    };
  },
};
