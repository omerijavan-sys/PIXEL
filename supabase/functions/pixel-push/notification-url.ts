// Where a notification leads. Shared by pixel-push and the app's Notifications
// page (src/lib/notification-url.ts), so a push and its row open the same place.

export type NotificationTarget = {
  type: string;
  from_user_id?: string | null;
  post_id?: string | null;
  reel_id?: string | null;
  event_id?: string | null;
  chat_group_id?: string | null;
  group_post_id?: string | null;
  page_post_id?: string | null;
};

/** In-app path, or null when there is nothing specific to open. */
export function notificationUrl(n: NotificationTarget): string | null {
  if (["message", "message_request", "call"].includes(n.type)) return n.from_user_id ? `/messages?with=${n.from_user_id}` : "/messages";
  if ((n.type === "group_message" || n.type === "group_call") && n.chat_group_id) return `/messages?group=${n.chat_group_id}`;
  if (n.type === "group_invite") return "/messages?groups=1";
  if (n.type === "follow_request" || n.type === "sign_in" || n.type === "moderation") return "/settings/privacy";
  if (n.type === "membership") return "/premium";
  if (n.type === "crew") return "/aura/crew";
  if (n.type === "aura" && !n.from_user_id) return "/aura";
  if (n.type === "friend_request") return "/friends";
  if (n.post_id) return `/post/${n.post_id}`;
  if (n.reel_id) return `/reels/${n.reel_id}`;
  if (n.group_post_id) return `/groups/post/${n.group_post_id}`;
  if (n.page_post_id) return `/pages/post/${n.page_post_id}`;
  if (n.event_id) return `/events/${n.event_id}`;
  return n.from_user_id ? `/profile/${n.from_user_id}` : null;
}
