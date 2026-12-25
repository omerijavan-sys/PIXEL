// Pure helpers for pixel-push: request validation and push text. Kept free of
// Deno and network APIs so they can be unit-tested with Bun.
import { notificationUrl } from "./notification-url.ts";

export type PushRequest =
  | { action: "notification"; notificationId: string }
  | { action: "public_key" }
  | { action: "test" };

export type NotificationRow = {
  id: string;
  user_id: string;
  from_user_id: string | null;
  type: string;
  title: string;
  body: string | null;
  post_id?: string | null;
  reel_id?: string | null;
  event_id?: string | null;
  chat_group_id?: string | null;
};

/** `ttl`: how many seconds a phone that is off or offline may still get it, a day unless given. */
export type PushMessage = { title: string; body: string; url: string; tag: string; ttl?: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRequest(input: unknown): PushRequest | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const body = input as Record<string, unknown>;
  if (typeof body.notification_id === "string") {
    return UUID.test(body.notification_id) ? { action: "notification", notificationId: body.notification_id } : null;
  }
  if (body.action === "public_key") return { action: "public_key" };
  if (body.action === "test") return { action: "test" };
  return null;
}

// Constant-time comparison for the database's shared secret.
export function safeEqual(given: string, expected: string): boolean {
  if (!given || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

const clip = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

// Stored title plus the text it is about; captions are quoted, comments are not.
const withStored = (n: NotificationRow, text: string, quote = false) => {
  const lead = clip(n.title || "PIXEL", 100);
  return text ? `${lead}: ${quote ? `"${text}"` : text}` : lead;
};

export function buildPush(n: NotificationRow, actorName: string | null): PushMessage {
  const actor = clip(actorName || "Someone", 40);
  const text = clip(n.body ?? "", 140);
  const withText = (lead: string, sep = ": ") => (text ? `${lead}${sep}${text}` : lead);
  const url = notificationUrl(n) ?? "/notifications";
  switch (n.type) {
    case "message":
      return { title: actor, body: text || "Sent you a message", url, tag: `dm-${n.from_user_id ?? n.id}` };
    // The group's name, then "@name: text". One per group on the phone, showing the newest.
    case "group_message":
      return { title: clip(n.title, 60), body: text, url, tag: `group-${n.chat_group_id ?? n.id}` };
    // Useless once the ringing stops; the call stays in Notifications.
    case "call":
      return { title: actor, body: `${text || "Call"}: tap to answer`, url, tag: `call-${n.from_user_id ?? n.id}`, ttl: 40 };
    // "@name started a voice call" in the group's name.
    case "group_call":
      return { title: clip(n.title, 60), body: `${text}: tap to join`, url, tag: `group-call-${n.chat_group_id ?? n.id}`, ttl: 40 };
    case "mention":
      return { title: "PIXEL", body: withText(`${actor} mentioned you`), url, tag: `mention-${n.id}` };
    case "story_reply":
      return { title: "PIXEL", body: withText(`${actor} replied to your story`), url, tag: `story-${n.id}` };
    case "story_reaction":
      return { title: "PIXEL", body: withText(`${actor} reacted to your story`, " "), url, tag: `story-${n.id}` };
    // Likes and comments are written by database triggers with the person's name
    // already in the title ("Amina commented on your post"); the body is the text.
    case "like":
      return { title: "PIXEL", body: withStored(n, text, true), url, tag: `like-${n.post_id ?? n.id}` };
    case "comment":
    case "comment_reply":
      return { title: "PIXEL", body: withStored(n, text), url, tag: `comment-${n.id}` };
    case "reel_like":
      return { title: "PIXEL", body: withStored(n, text, true), url, tag: `reel-like-${n.reel_id ?? n.id}` };
    case "reel_comment":
    case "reel_comment_reply":
      return { title: "PIXEL", body: withStored(n, text), url, tag: `comment-${n.id}` };
    case "tag":
      return { title: "PIXEL", body: withStored(n, text, true), url, tag: `tag-${n.post_id ?? n.id}` };
    case "comment_reaction":
      return { title: "PIXEL", body: withStored(n, text, true), url, tag: `comment-reaction-${n.id}` };
    // Follows and friend requests: the title already says who and what.
    case "follow":
    case "follow_accept":
    case "friend_accept":
      return { title: "PIXEL", body: withStored(n, ""), url, tag: `${n.type}-${n.from_user_id ?? n.id}` };
    case "follow_request":
      return { title: "PIXEL", body: withStored(n, ""), url, tag: `follow_request-${n.from_user_id ?? n.id}` };
    case "friend_request":
      return { title: "PIXEL", body: withStored(n, ""), url, tag: `friend_request-${n.from_user_id ?? n.id}` };
    case "event_invite":
      return { title: "PIXEL", body: withStored(n, text, true), url, tag: `event-${n.event_id ?? n.id}` };
    default:
      return {
        title: clip(n.title || "PIXEL", 80),
        body: text || (n.from_user_id ? `From ${actor}` : "You have a new notification"),
        url,
        tag: `n-${n.id}`,
      };
  }
}
