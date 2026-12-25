import { supabase } from "@/integrations/supabase/client";
import { tr } from "@/lib/i18n";

const FALLBACK: RTCIceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
  {
    urls: ["turn:openrelay.metered.ca:80", "turn:openrelay.metered.ca:443", "turn:openrelay.metered.ca:80?transport=tcp", "turns:openrelay.metered.ca:443?transport=tcp"],
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];
const HOUR = 60 * 60 * 1000;
let servers = FALLBACK;
let freshUntil = 0;

/** Settings for a call: how two phones find each other, and the relay for when they can't connect directly. */
export const iceConfiguration = (): RTCConfiguration => ({ iceServers: servers, iceCandidatePoolSize: 10, bundlePolicy: "max-bundle", rtcpMuxPolicy: "require" });

/**
 * Gets a relay from `turn-credentials`, the function PIXEL shares with Primegram X. Wait for this before calling;
 * if it can't answer in time, the free public relay is used instead.
 */
export async function prepareIce() {
  if (Date.now() < freshUntil) return;
  const tooSlow = new Promise<{ data: null; error: Error }>((resolve) => setTimeout(() => resolve({ data: null, error: new Error(tr("Timed out")) }), 5000));
  const { data, error } = await Promise.race([supabase.functions.invoke("turn-credentials"), tooSlow]);
  const found = (data as { iceServers?: RTCIceServer[] } | null)?.iceServers;
  if (error || !Array.isArray(found) || !found.length) {
    console.error("[calls] No relay from turn-credentials, using the public one", error);
    servers = FALLBACK;
    return;
  }
  servers = [...FALLBACK.slice(0, 2), ...found];
  freshUntil = Date.now() + 12 * HOUR; // they work for 24
}
