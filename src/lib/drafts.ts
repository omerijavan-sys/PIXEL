import type { PostMusic } from "@/lib/music";
import type { TaggedPerson } from "@/lib/posts";
import type { CommentsFrom, PostAudience } from "@/lib/reactions";

/** Posts someone started, kept on this device only. Photos and videos are too big to keep, so they are chosen again. */
export type Draft = {
  id: string; savedAt: string;
  caption: string; audience: PostAudience; commentsFrom: CommentsFrom; backdrop: string | null;
  feeling: string; location: string; music: PostMusic | null; tagged: TaggedPerson[]; pollOptions: string[] | null;
};

export const MAX_DRAFTS = 20;
const keyOf = (userId: string) => `pixel-drafts-${userId}`;

export function parseDrafts(saved: string | null): Draft[] {
  try {
    const list: unknown = JSON.parse(saved || "[]");
    return Array.isArray(list) ? list.filter((draft): draft is Draft => typeof draft?.id === "string" && typeof draft?.caption === "string") : [];
  } catch { return []; }
}

/** The draft goes first, replacing its older version; the oldest make room. */
export const withDraft = (drafts: Draft[], draft: Draft) => [draft, ...drafts.filter((other) => other.id !== draft.id)].slice(0, MAX_DRAFTS);

export const readDrafts = (userId: string) => { try { return parseDrafts(localStorage.getItem(keyOf(userId))); } catch { return []; } };
/** Throws when the device has no room left. */
export function writeDrafts(userId: string, drafts: Draft[]) {
  if (drafts.length) localStorage.setItem(keyOf(userId), JSON.stringify(drafts));
  else localStorage.removeItem(keyOf(userId));
}
