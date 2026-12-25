import { describe, expect, test } from "bun:test";
import { androidChannel, buildPush, parseRequest, safeEqual, type NotificationRow } from "./payload.ts";

const id = "4f1c2a3b-1d2e-4f50-8a9b-0c1d2e3f4a5b";
const row = (patch: Partial<NotificationRow>): NotificationRow => ({
  id, user_id: "u1", from_user_id: "u2", type: "other", title: "Hello", body: null, ...patch,
});

describe("pixel-push request parsing", () => {
  test("accepts a notification id from the database", () => {
    expect(parseRequest({ notification_id: id })).toEqual({ action: "notification", notificationId: id });
  });

  test("rejects ids that are not UUIDs", () => {
    expect(parseRequest({ notification_id: "1; drop table" })).toBeNull();
  });

  test("accepts the signed-in user actions", () => {
    expect(parseRequest({ action: "public_key" })).toEqual({ action: "public_key" });
    expect(parseRequest({ action: "test" })).toEqual({ action: "test" });
  });

  test("rejects anything else", () => {
    expect(parseRequest(null)).toBeNull();
    expect(parseRequest([])).toBeNull();
    expect(parseRequest({ action: "send", user_id: "u1" })).toBeNull();
  });
});

describe("pixel-push secret check", () => {
  test("matches only the exact secret", () => {
    expect(safeEqual("abc123", "abc123")).toBe(true);
    expect(safeEqual("abc124", "abc123")).toBe(false);
    expect(safeEqual("abc", "abc123")).toBe(false);
    expect(safeEqual("", "")).toBe(false);
  });
});

describe("pixel-push message text", () => {
  test("calls ring once and don't arrive late", () => {
    expect(buildPush(row({ type: "call", title: "@amina called you", body: "Voice call" }), "Amina"))
      .toEqual({ title: "Amina", body: "Voice call: tap to answer", url: "/messages?with=u2", tag: "call-u2", ttl: 40 });
  });

  test("calls and the rest use the channels the app makes", async () => {
    const app = await Bun.file(new URL("../../../src/lib/push.ts", import.meta.url)).text();
    const channels = ["call", "group_call", "message"].map((type) => androidChannel(buildPush(row({ type }), "Amina")));
    expect(channels).toEqual(["pixel-calls", "pixel-calls", "pixel-activity"]);
    for (const channel of channels) expect(app).toContain(`id: "${channel}"`);
  });

  test("messages show the sender and text, and open the chat", () => {
    expect(buildPush(row({ type: "message", body: "See you at 6" }), "Amina")).toEqual({
      title: "Amina", body: "See you at 6", url: "/messages?with=u2", tag: "dm-u2",
    });
  });

  test("group messages show the group, open it and replace the last one", () => {
    expect(buildPush(row({ type: "group_message", title: "Picnic", body: "@amina: who brings cake?", chat_group_id: "g1" }), "Amina")).toEqual({
      title: "Picnic", body: "@amina: who brings cake?", url: "/messages?group=g1", tag: "group-g1",
    });
  });

  test("group calls open the group and expire with the ringing", () => {
    expect(buildPush(row({ type: "group_call", title: "Picnic", body: "@amina started a voice call", chat_group_id: "g1" }), "Amina")).toEqual({
      title: "Picnic", body: "@amina started a voice call: tap to join", url: "/messages?group=g1", tag: "group-call-g1", ttl: 40,
    });
  });

  test("mentions and story activity name the person", () => {
    expect(buildPush(row({ type: "mention", body: "look @[Amina]" }), "Ben").body).toBe("Ben mentioned you: look @[Amina]");
    expect(buildPush(row({ type: "story_reaction", body: "🔥" }), "Ben").body).toBe("Ben reacted to your story 🔥");
    expect(buildPush(row({ type: "story_reply", body: null }), null).body).toBe("Someone replied to your story");
  });

  test("likes and comments use the stored title and link to the right page", () => {
    expect(buildPush(row({ type: "like", title: "Amina reacted ❤️ to your post", body: "Sunset", post_id: "p1" }), "Amina")).toEqual({
      title: "PIXEL", body: 'Amina reacted ❤️ to your post: "Sunset"', url: "/post/p1", tag: "like-p1",
    });
    expect(buildPush(row({ type: "comment", title: "Ben commented on your post", body: "Wow!" }), "Ben").body)
      .toBe("Ben commented on your post: Wow!");
    expect(buildPush(row({ type: "reel_comment_reply", title: "Ben replied to your comment", body: null, reel_id: "r1" }), "Ben")).toEqual({
      title: "PIXEL", body: "Ben replied to your comment", url: "/reels/r1", tag: `comment-${id}`,
    });
    expect(buildPush(row({ type: "reel_like", title: "Ben liked your reel", body: null, reel_id: "r1" }), "Ben").tag).toBe("reel-like-r1");
  });

  test("follows and friend requests link to the person or the page to answer them", () => {
    expect(buildPush(row({ type: "follow", title: "Ben started following you" }), "Ben")).toEqual({
      title: "PIXEL", body: "Ben started following you", url: "/profile/u2", tag: "follow-u2",
    });
    expect(buildPush(row({ type: "follow_request", title: "Ben asked to follow you" }), "Ben").url).toBe("/settings/privacy");
    expect(buildPush(row({ type: "friend_request", title: "Ben sent you a friend request" }), "Ben").url).toBe("/friends");
    expect(buildPush(row({ type: "friend_accept", title: "Ben accepted your friend request" }), "Ben").url).toBe("/profile/u2");
  });

  test("event invites open the event", () => {
    expect(buildPush(row({ type: "event_invite", title: "Ben invited you to an event", body: "Beach day", event_id: "e1" }), "Ben")).toEqual({
      title: "PIXEL", body: 'Ben invited you to an event: "Beach day"', url: "/events/e1", tag: "event-e1",
    });
  });

  test("tags and comment reactions quote what they are about", () => {
    const tag = buildPush(row({ type: "tag", title: "Ben tagged you in a post", body: "Beach day", post_id: "p1" }), "Ben");
    expect(tag.body).toBe('Ben tagged you in a post: "Beach day"');
    expect(tag.tag).toBe("tag-p1");
    expect(buildPush(row({ type: "comment_reaction", title: "Ben loved your comment", body: "Nice", post_id: "p1" }), "Ben").body).toBe('Ben loved your comment: "Nice"');
  });

  test("group and Page posts open the post they are about", () => {
    const comment = buildPush(row({ type: "community_comment", title: "Ben commented on your group post", body: "Nice", group_post_id: "g1" }), "Ben");
    expect(comment.url).toBe("/groups/post/g1");
    expect(comment.body).toBe("Ben commented on your group post: Nice");
    const reaction = buildPush(row({ type: "community_reaction", title: "Ben reacted ❤️ to your Page post", page_post_id: "p9" }), "Ben");
    expect(reaction.url).toBe("/pages/post/p9");
  });

  test("event reminders open the event", () => {
    const push = buildPush(row({ type: "event_reminder", title: "Your event starts within an hour", body: "Beach day", event_id: "e1", from_user_id: null }), null);
    expect(push.url).toBe("/events/e1");
    expect(push.body).toContain("Beach day");
  });

  test("unknown types fall back to the stored title", () => {
    expect(buildPush(row({ type: "something_new", title: "Hello", from_user_id: null }), null)).toEqual({
      title: "Hello", body: "You have a new notification", url: "/notifications", tag: `n-${id}`,
    });
  });

  test("long text is shortened", () => {
    const push = buildPush(row({ type: "message", body: "x".repeat(500) }), "A");
    expect(push.body.length).toBe(140);
    expect(push.body.endsWith("…")).toBe(true);
  });
});
