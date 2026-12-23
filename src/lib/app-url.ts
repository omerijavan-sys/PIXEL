import { Capacitor } from "@capacitor/core";
import { canonicalOrigin } from "@/lib/public-seo";

/** Absolute URL for an in-app path, honouring the deployment's base path (e.g. /PIXEL/ on GitHub Pages). */
export function appUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return `${window.location.origin}${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Link to send to someone else. The Android app runs on its own private address, so it shares the website's. */
export const shareUrl = (path: string) => Capacitor.isNativePlatform() ? `${canonicalOrigin}${path}` : appUrl(path);
