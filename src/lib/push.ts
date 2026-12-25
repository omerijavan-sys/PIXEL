// Turns push notifications on and off for this device.
// Browsers use the Push API with a service worker (public/pixel-sw.js).
// The Android app uses Firebase Cloud Messaging, which only works once a
// google-services.json is added and the build sets VITE_ANDROID_PUSH=true.
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { language, tr } from "@/lib/i18n";

export type PushStatus = "unsupported" | "denied" | "off" | "on";

const isNative = () => Capacitor.isNativePlatform();
const androidPushEnabled = () => import.meta.env.VITE_ANDROID_PUSH === "true";
const swUrl = () => `${import.meta.env.BASE_URL}pixel-sw.js`;
const FCM_TOKEN_KEY = "pixel-fcm-token";
/** Set only when someone turns notifications off themselves, never by signing out. */
const OFF_KEY = "pixel-push-off";
/** Fires on the window whenever this device's notifications go on or off. */
export const PUSH_CHANGED = "pixel-push-changed";
const announce = () => window.dispatchEvent(new Event(PUSH_CHANGED));

// supabase-js is typed against the generated (older) schema, which doesn't list
// the push tables yet.
const db = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
  from: (table: string) => {
    update: (values: Record<string, unknown>) => { eq: (column: string, value: string) => PromiseLike<{ error: unknown }> };
    delete: () => { eq: (column: string, value: string) => PromiseLike<{ error: unknown }> };
  };
};

export function pushUnsupportedReason(): string | null {
  if (isNative()) {
    return androidPushEnabled() ? null : tr("Phone notifications are coming in the next PIXEL app update.");
  }
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    // iPhone and iPad only allow web push after "Add to Home Screen".
    return /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? tr("On iPhone, add PIXEL to your Home Screen first, then turn this on from there.")
      : tr("This browser doesn't support push notifications.");
  }
  return null;
}

async function webSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration(swUrl());
  return reg ? reg.pushManager.getSubscription() : null;
}

async function pushPermission(): Promise<"granted" | "denied" | "ask"> {
  let state: string = isNative() ? "" : Notification.permission;
  if (isNative()) state = (await (await import("@capacitor/push-notifications")).PushNotifications.checkPermissions()).receive;
  return state === "granted" || state === "denied" ? state : "ask";
}

export async function getPushStatus(): Promise<PushStatus> {
  if (pushUnsupportedReason()) return "unsupported";
  const permission = await pushPermission();
  if (permission === "denied") return "denied";
  return permission === "granted" && (isNative() ? localStorage.getItem(FCM_TOKEN_KEY) : await webSubscription()) ? "on" : "off";
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function register(kind: "web" | "fcm", endpoint: string, p256dh?: string, auth?: string) {
  const { error } = await db.rpc("register_push_device", {
    _kind: kind, _endpoint: endpoint, _p256dh: p256dh ?? null, _auth: auth ?? null,
    _user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw new Error(error.message);
  // Notifications arrive in the language PIXEL has on this device.
  const { error: languageError } = await db.from("push_subscriptions").update({ language }).eq("endpoint", endpoint);
  if (languageError) console.error("[push] Could not save the language", languageError);
}

async function enableWeb() {
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") throw new Error(tr("Notifications are blocked. Allow them for PIXEL in your browser settings."));
  const reg = await navigator.serviceWorker.register(swUrl(), { scope: import.meta.env.BASE_URL });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { data, error } = await supabase.functions.invoke("pixel-push", { body: { action: "public_key" } });
    if (error || !data?.public_key) throw new Error(tr("Couldn't reach the notification service. Try again later."));
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(data.public_key as string),
    });
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error(tr("This browser returned an incomplete subscription."));
  await register("web", json.endpoint, json.keys.p256dh, json.keys.auth);
}

async function enableAndroid() {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") perm = await PushNotifications.requestPermissions();
  if (perm.receive !== "granted") throw new Error(tr("Notifications are blocked. Allow them for PIXEL in your phone's settings."));
  // Android's own settings list these by name. pixel-push sends calls to the first and the rest to the second.
  await PushNotifications.createChannel({ id: "pixel-calls", name: tr("Calls"), importance: 5, visibility: 1, vibration: true });
  await PushNotifications.createChannel({ id: "pixel-activity", name: tr("Messages and activity"), importance: 4, vibration: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const handles: { remove: () => Promise<void> }[] = [];
  try {
    const token = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(tr("Couldn't register this phone. Try again."))), 15000);
      void PushNotifications.addListener("registration", (t) => resolve(t.value)).then((h) => handles.push(h));
      void PushNotifications.addListener("registrationError", (e) => reject(new Error(e.error))).then((h) => handles.push(h));
      PushNotifications.register().catch(reject);
    });
    await register("fcm", token);
    localStorage.setItem(FCM_TOKEN_KEY, token);
  } finally {
    clearTimeout(timer);
    handles.forEach((h) => void h.remove());
  }
}

/** Signing out other devices can also drop this one's registration, so put it back if it was on. */
export async function restorePush() {
  if (await getPushStatus() === "on") await enablePush();
}

export async function enablePush() {
  const reason = pushUnsupportedReason();
  if (reason) throw new Error(reason);
  if (isNative()) await enableAndroid();
  else await enableWeb();
  localStorage.removeItem(OFF_KEY);
  announce();
}

/** Someone turned notifications off in Settings; they stay off until turned on again. */
export async function turnOffPush() {
  localStorage.setItem(OFF_KEY, "1");
  await disablePush();
}

let keeping: Promise<void> | null = null;
let keptFor: string | null = null;
/**
 * Registers this device for whoever is signed in, whenever the phone or browser already allows
 * notifications. Never asks. Also renews addresses that changed and rows that went missing.
 */
export function keepPushOn(userId: string): Promise<void> {
  if (keeping) return keeping;
  if (keptFor === userId || localStorage.getItem(OFF_KEY) || pushUnsupportedReason()) return Promise.resolve();
  keeping = (async () => {
    if (await pushPermission() !== "granted") return;
    if (isNative()) await enableAndroid();
    else await enableWeb();
    keptFor = userId;
    // Turned off while this was still registering.
    if (localStorage.getItem(OFF_KEY)) await disablePush();
    else announce();
  })().finally(() => { keeping = null; });
  return keeping;
}

/** Whether it makes sense to suggest notifications: possible here, not asked yet and not turned off. */
export async function canSuggestPush() {
  return !pushUnsupportedReason() && !localStorage.getItem(OFF_KEY) && await pushPermission() === "ask";
}

// Removes this device so it stops getting pushes. Also used on sign-out, so the
// next person to sign in on a shared device doesn't receive the last user's alerts.
export async function disablePush() {
  if (pushUnsupportedReason()) return;
  keptFor = null;
  await removeDevice();
  announce();
}

async function removeDevice() {
  if (isNative()) {
    const token = localStorage.getItem(FCM_TOKEN_KEY);
    localStorage.removeItem(FCM_TOKEN_KEY);
    if (token) await db.from("push_subscriptions").delete().eq("endpoint", token);
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.unregister().catch(() => undefined);
    return;
  }
  const sub = await webSubscription();
  if (!sub) return;
  await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe().catch(() => undefined);
}

export async function sendTestPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke("pixel-push", { body: { action: "test" } });
  if (error) throw new Error(tr("Couldn't send a test notification."));
  return Number(data?.sent ?? 0);
}

// Android: opening a tapped notification goes to the page it is about.
let listening = false;
export function listenForTaps() {
  if (!isNative() || !androidPushEnabled() || listening) return;
  listening = true;
  void import("@capacitor/push-notifications").then(({ PushNotifications }) => {
    void PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      const url = (action.notification.data as { url?: string } | undefined)?.url;
      if (url && url.startsWith("/")) window.location.assign(url);
    });
  });
}
