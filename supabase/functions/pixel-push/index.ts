// PIXEL push notifications (web browsers and, once Firebase is set up, Android).
//
// Callers:
// - The database trigger push_new_notification sends { notification_id } with the
//   x-push-secret header from push_private. Only it can push to other people.
// - A signed-in user sends { action: "public_key" } to get the VAPID key for the
//   browser, or { action: "test" } to push a test to their own devices.
//
// The VAPID key pair is generated on first use and kept in push_private, so web
// push needs no manual setup. Android needs the PIXEL_FCM_SERVICE_ACCOUNT secret.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { androidChannel, buildPush, parseRequest, safeEqual, testPush, type NotificationRow, type PushMessage } from "./payload.ts";
import type { Words } from "./notices-sw.ts";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

type Subscription = { id: string; kind: "web" | "fcm"; endpoint: string; p256dh: string | null; auth: string | null; language: string };

const getPrivate = async (db: SupabaseClient, key: string) =>
  (await db.from("push_private").select("value").eq("key", key).maybeSingle()).data?.value as string | undefined;

async function vapidKeys(db: SupabaseClient) {
  let publicKey = await getPrivate(db, "vapid_public");
  let privateKey = await getPrivate(db, "vapid_private");
  if (!publicKey || !privateKey) {
    const keys = webpush.generateVAPIDKeys();
    // ignoreDuplicates: if two first calls race, the first pair stored wins.
    await db.from("push_private").upsert(
      [{ key: "vapid_public", value: keys.publicKey }, { key: "vapid_private", value: keys.privateKey }],
      { onConflict: "key", ignoreDuplicates: true },
    );
    publicKey = await getPrivate(db, "vapid_public");
    privateKey = await getPrivate(db, "vapid_private");
  }
  if (!publicKey || !privateKey) throw new Error("Could not load push keys");
  return { publicKey, privateKey };
}

// ── Firebase Cloud Messaging (Android) ─────────────────────────────────────
const b64url = (input: ArrayBuffer | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

async function fcmAccessToken(sa: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`FCM auth failed (${res.status})`);
  return (await res.json()).access_token as string;
}

function serviceAccount(): ServiceAccount | null {
  // PIXEL is a child app of Primegram X, so it falls back to Primegram X's own Firebase service account.
  const raw = Deno.env.get("PIXEL_FCM_SERVICE_ACCOUNT") ?? Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw);
    return sa?.project_id && sa?.client_email && sa?.private_key ? sa : null;
  } catch {
    console.error("PIXEL_FCM_SERVICE_ACCOUNT is not valid JSON");
    return null;
  }
}

// ── Languages ──────────────────────────────────────────────────────────────
// English and Swahili are in this function; the rest are the files the app itself downloads.
const LANGUAGE_FILES = "https://omerijavan-sys.github.io/PIXEL/languages/";
const languages = new Map<string, { words: Words | null; until: number }>();
async function wordsFor(language: string): Promise<Words | null> {
  if (language === "en" || language === "sw" || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language)) return null;
  const kept = languages.get(language);
  if (kept && kept.until > Date.now()) return kept.words;
  let words = kept?.words ?? null, minutes = 60;
  try {
    const res = await fetch(`${LANGUAGE_FILES}${language}.json`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(String(res.status));
    words = await res.json() as Words;
  } catch (e) {
    minutes = 5; // English meanwhile
    console.error("language file failed", language, (e as Error).message);
  }
  languages.set(language, { words, until: Date.now() + minutes * 60_000 });
  return words;
}

// ── Delivery ───────────────────────────────────────────────────────────────
async function deliver(db: SupabaseClient, userId: string, pushIn: (language: string, words: Words | null) => PushMessage) {
  const { data } = await db.from("push_subscriptions").select("id, kind, endpoint, p256dh, auth, language").eq("user_id", userId);
  const subs = (data ?? []) as Subscription[];
  const words = new Map(await Promise.all([...new Set(subs.map((s) => s.language))].map(async (l) => [l, await wordsFor(l)] as const)));
  let sent = 0;
  const dead: string[] = [];

  const web = subs.filter((s) => s.kind === "web");
  if (web.length) {
    const { publicKey, privateKey } = await vapidKeys(db);
    webpush.setVapidDetails("mailto:support@primegramx.co.ke", publicKey, privateKey);
    await Promise.all(web.map(async (s) => {
      const push = pushIn(s.language, words.get(s.language) ?? null);
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh!, auth: s.auth! } },
          JSON.stringify(push),
          { TTL: push.ttl ?? 86400, urgency: "high", topic: push.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || undefined },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.id);
        else console.error("web push failed", code, (e as Error).message);
      }
    }));
  }

  const android = subs.filter((s) => s.kind === "fcm");
  const sa = android.length ? serviceAccount() : null;
  if (sa) {
    const token = await fcmAccessToken(sa);
    for (const s of android) {
      const push = pushIn(s.language, words.get(s.language) ?? null);
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: s.endpoint,
            notification: { title: push.title, body: push.body },
            data: { url: push.url, tag: push.tag },
            android: { priority: "HIGH", ...(push.ttl ? { ttl: `${push.ttl}s` } : {}), notification: { tag: push.tag, channel_id: androidChannel(push) } },
          },
        }),
      });
      if (res.ok) sent++;
      else {
        const text = await res.text();
        if (text.includes("UNREGISTERED") || res.status === 404) dead.push(s.id);
        else console.error("fcm push failed", res.status, text.slice(0, 300));
      }
    }
  }

  if (dead.length) await db.from("push_subscriptions").delete().in("id", dead);
  return { sent, removed: dead.length, devices: subs.length, android_configured: !android.length || !!sa };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const request = parseRequest(await req.json().catch(() => null));
  if (!request) return json({ error: "Invalid request" }, 400);

  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
      db: { schema: "pixel" },
    });

    if (request.action === "notification") {
      const secret = await getPrivate(db, "push_secret");
      if (!secret || !safeEqual(req.headers.get("x-push-secret") ?? "", secret)) return json({ error: "Unauthorized" }, 401);

      const { data: n } = await db.from("notifications")
        .select("id, user_id, from_user_id, type, title, body, post_id, reel_id, event_id, chat_group_id, group_post_id, page_post_id").eq("id", request.notificationId).maybeSingle();
      if (!n) return json({ skipped: "missing" });
      const row = n as NotificationRow;
      if (row.from_user_id && row.from_user_id === row.user_id) return json({ skipped: "self" });
      // Respect blocks: no pushes from someone the recipient has blocked (or who blocked them).
      if (row.from_user_id) {
        const { data: blocked } = await db.from("blocked_users").select("blocker_id")
          .or(`and(blocker_id.eq.${row.user_id},blocked_id.eq.${row.from_user_id}),and(blocker_id.eq.${row.from_user_id},blocked_id.eq.${row.user_id})`)
          .limit(1);
        if (blocked?.length) return json({ skipped: "blocked" });
      }
      let actor: string | null = null;
      if (row.from_user_id) {
        const { data: p } = await db.from("profiles").select("full_name, username").eq("id", row.from_user_id).maybeSingle();
        actor = (p?.full_name as string | null) || (p?.username as string | null) || null;
      }
      return json(await deliver(db, row.user_id, (language, words) => buildPush(row, actor, language, words)));
    }

    // Signed-in user actions.
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const { data: claims, error } = await db.auth.getClaims(authHeader.slice(7));
    const userId = claims?.claims?.sub;
    if (error || typeof userId !== "string" || claims?.claims?.role !== "authenticated") return json({ error: "Unauthorized" }, 401);

    if (request.action === "public_key") return json({ public_key: (await vapidKeys(db)).publicKey });

    return json(await deliver(db, userId, testPush));
  } catch (e) {
    console.error("pixel-push", e);
    return json({ error: "Push failed" }, 500);
  }
});
