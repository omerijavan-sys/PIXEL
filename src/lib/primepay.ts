import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { supabase } from "@/integrations/supabase/client";

/**
 * Prime Pay (Aurora Empire's KES wallet) lives at https://auroraprime.co.ke/primepay and shares PIXEL's logins.
 * PIXEL is on another site, so the person's session goes over in the #fragment, which never reaches a server
 * (the same hand-off Primegram X uses). Money moves only inside Prime Pay, after its PIN.
 */
export const PRIME_PAY_URL = (import.meta.env.VITE_PRIME_PAY_URL ?? "https://auroraprime.co.ke/primepay").replace(/\/$/, "");

async function open(url: string) {
  if (Capacitor.isNativePlatform()) await Browser.open({ url });
  else window.location.href = url;
}

export async function openPrimePay(path = "/") {
  const dest = path.startsWith("/") ? path : `/${path}`;
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  await open(s
    ? `${PRIME_PAY_URL}/auth/handoff?to=${encodeURIComponent(dest)}#access_token=${encodeURIComponent(s.access_token)}&refresh_token=${encodeURIComponent(s.refresh_token)}`
    : `${PRIME_PAY_URL}/login?next=${encodeURIComponent(dest)}`);
}

/**
 * Tip someone in KES. By account id, not @username: PIXEL usernames can differ from Primegram's,
 * and the id is the same account in both.
 */
export function tipWithPrimePay(userId: string) {
  const back = Capacitor.isNativePlatform() ? "" : `&back=${encodeURIComponent(window.location.href)}`;
  return openPrimePay(`/tip/${encodeURIComponent(userId)}?app=pixel${back}`);
}
