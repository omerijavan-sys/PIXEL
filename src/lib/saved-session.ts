/**
 * Whether this device still holds a saved PIXEL sign-in. Supabase keeps it in local storage under
 * sb-<project>-auth-token. When the app opens with an expired token and can't reach the server
 * (weak signal, no data), Supabase reports "no session" for the moment but keeps the saved one and
 * refreshes it once the connection is back, so the app should wait rather than show Get started.
 */
export function savedSessionKey(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;
  try {
    const ref = new URL(supabaseUrl).hostname.split(".")[0];
    return ref ? `sb-${ref}-auth-token` : null;
  } catch {
    return null;
  }
}

export function hasSavedSession(storage: Pick<Storage, "getItem"> | undefined, supabaseUrl: string | undefined): boolean {
  const key = savedSessionKey(supabaseUrl);
  if (!key || !storage) return false;
  try {
    const raw = storage.getItem(key);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { refresh_token?: unknown } | null;
    return typeof parsed?.refresh_token === "string" && parsed.refresh_token.length > 0;
  } catch {
    return false;
  }
}
