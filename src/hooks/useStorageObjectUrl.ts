import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type PrivateMediaBucket = "posts" | "reels";

export function useStorageObjectUrl(url: string | null | undefined, bucket: PrivateMediaBucket, enabled = true) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!url || !enabled) {
      setResolvedUrl(null);
      setLoading(false);
      return;
    }

    let path: string;
    try {
      const parsed = new URL(url);
      const publicPrefix = `/storage/v1/object/public/${bucket}/`;
      const signedPrefix = `/storage/v1/object/sign/${bucket}/`;
      if (parsed.pathname.includes(signedPrefix)) {
        setResolvedUrl(url);
        setLoading(false);
        return;
      }
      const prefixIndex = parsed.pathname.indexOf(publicPrefix);
      if (prefixIndex === -1) {
        setResolvedUrl(url);
        setLoading(false);
        return;
      }
      path = decodeURIComponent(parsed.pathname.slice(prefixIndex + publicPrefix.length));
    } catch (error) {
      console.error("[protected-media] Invalid media URL", error);
      setResolvedUrl(null);
      setLoading(false);
      return;
    }

    setResolvedUrl(null);
    setLoading(true);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refreshUrl = async () => {
      try {
        const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 600);
        if (error) throw error;
        if (!active) return;
        setResolvedUrl(data.signedUrl);
        timer = setTimeout(() => void refreshUrl(), 8 * 60 * 1000);
      } catch (error: unknown) {
        console.error("[protected-media] Could not authorize media", error);
        if (active) setResolvedUrl(null);
      } finally {
        if (active) setLoading(false);
      }
    };
    void refreshUrl();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [url, bucket, enabled]);

  return { url: resolvedUrl, loading };
}

