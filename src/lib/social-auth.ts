import type { OAuthProvider } from "@lovable.dev/cloud-auth-js";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { appUrl } from "@/lib/app-url";

/** Lovable's sign-in broker lives at /~oauth on Lovable-hosted domains only. */
const onLovableHost = () => /(^|\.)(lovable\.app|lovableproject\.com|lovable\.dev)$/.test(window.location.hostname);

const NAMES: Record<OAuthProvider, string> = { google: "Google", apple: "Apple" } as Record<OAuthProvider, string>;

async function providerEnabled(provider: OAuthProvider): Promise<boolean> {
  try {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    if (!response.ok) return true; // can't tell, let the real attempt report the problem
    const settings = (await response.json()) as { external?: Record<string, boolean> };
    return settings.external?.[provider] !== false;
  } catch {
    return true;
  }
}

/**
 * Starts Google/Apple sign-in. On Lovable-hosted domains it uses Lovable's managed broker;
 * everywhere else (Vercel, GitHub Pages, custom domains) the broker doesn't exist and
 * navigating to it gives a 404, so we use the database's own OAuth endpoint instead.
 * Returns true when the browser is being redirected.
 */
export async function signInWithProvider(provider: OAuthProvider, nextPath: string): Promise<boolean> {
  const redirectTo = appUrl(nextPath);
  if (onLovableHost()) {
    const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: redirectTo });
    if (result.error) throw result.error;
    return Boolean(result.redirected);
  }
  if (!(await providerEnabled(provider))) {
    throw new Error(`${NAMES[provider]} sign-in isn't switched on for this site yet. Use email for now.`);
  }
  const { error } = await supabase.auth.signInWithOAuth({ provider: provider as "google" | "apple", options: { redirectTo } });
  if (error) throw error;
  return true;
}
