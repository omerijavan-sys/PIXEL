import type { OAuthProvider } from "@lovable.dev/cloud-auth-js";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { appUrl } from "@/lib/app-url";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { tr } from "@/lib/i18n";

/** The app registers this scheme, so Android hands the sign-in result back to PIXEL. */
export const NATIVE_AUTH_REDIRECT = "com.pixel.social://auth-callback";

/** Finishes a sign-in that happened in the system browser (Google blocks sign-in inside app webviews). */
let listening = false;
export function listenForNativeSignIn() {
  if (!Capacitor.isNativePlatform() || listening) return;
  listening = true;
  void App.addListener("appUrlOpen", async ({ url }) => {
    if (!url.startsWith(NATIVE_AUTH_REDIRECT)) return;
    try {
      const parsed = new URL(url.replace("#", "?"));
      const code = parsed.searchParams.get("code");
      const accessToken = parsed.searchParams.get("access_token");
      const refreshToken = parsed.searchParams.get("refresh_token");
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
      } else if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (error) throw error;
      } else {
        throw new Error(parsed.searchParams.get("error_description") || tr("Sign-in was cancelled"));
      }
    } catch (error) {
      console.error("[auth] native sign-in failed", error);
    } finally {
      void Browser.close().catch(() => {});
    }
  });
}

/** Lovable's sign-in broker lives at /~oauth on Lovable-hosted domains only. */
const onLovableHost = () => /(^|\.)(lovable\.app|lovableproject\.com|lovable\.dev)$/.test(window.location.hostname);

const NAMES: Record<OAuthProvider, string> = { google: "Google", apple: "Apple" } as Record<OAuthProvider, string>;

/**
 * Supabase's shared redirect allow list only covers https://auroraprime.co.ke/ai/**, so on the web
 * Google returns to that address and the main site forwards straight to PIXEL's /auth page. The
 * session tokens ride along in the URL fragment, which browsers keep across the redirect.
 */
const MAIN_SITE_AUTH_BRIDGE = "https://auroraprime.co.ke/ai/pixel-auth";

function webOAuthReturn(nextPath: string): string {
  const host = window.location.hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const target = `/auth?next=${encodeURIComponent(nextPath)}`;
  return local ? appUrl(target) : `${MAIN_SITE_AUTH_BRIDGE}${target}`;
}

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
  if (Capacitor.isNativePlatform()) {
    if (!(await providerEnabled(provider))) throw new Error(tr("{NAMES} sign-in isn't switched on for this site yet. Use email for now.", { NAMES: NAMES[provider] }));
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: provider as "google" | "apple",
      options: { redirectTo: NATIVE_AUTH_REDIRECT, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw error ?? new Error(tr("Couldn't start sign-in"));
    await Browser.open({ url: data.url });
    return true;
  }
  const redirectTo = onLovableHost() ? appUrl(nextPath) : webOAuthReturn(nextPath);
  if (onLovableHost()) {
    const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: redirectTo });
    if (result.error) throw result.error;
    return Boolean(result.redirected);
  }
  if (!(await providerEnabled(provider))) {
    throw new Error(tr("{NAMES} sign-in isn't switched on for this site yet. Use email for now.", { NAMES: NAMES[provider] }));
  }
  const { error } = await supabase.auth.signInWithOAuth({ provider: provider as "google" | "apple", options: { redirectTo } });
  if (error) throw error;
  return true;
}
