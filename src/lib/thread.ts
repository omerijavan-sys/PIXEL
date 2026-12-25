import type { ChatSetting } from "@/lib/chat-settings";
import { messagePreview } from "@/lib/messages";

/** How many messages a chat loads at a time. */
export const THREAD_PAGE = 100;

export interface ThreadMessage { id: string; sender_id: string; content: string; created_at: string; pinned_at?: string | null; expires_at?: string | null }

/** Older messages before the ones shown, without repeating any. */
export const addEarlier = <T extends { id: string }>(shown: T[], earlier: T[]): T[] => {
  const ids = new Set(shown.map((message) => message.id));
  return [...earlier.filter((message) => !ids.has(message.id)), ...shown];
};

/** What someone typed, as a pattern for the database's ilike. */
export const likePattern = (text: string) => `%${text.trim().replace(/[\\%_]/g, "\\$&")}%`;

/** Search finds words, including in polls and the names of documents. Photos, GIFs and voice notes are stored as links, which would match by accident. */
export const onlyWords = <T extends { content: string }>(messages: T[], text: string) => messages.filter(({ content }) =>
  messagePreview(content, false) === content || (/^\[(poll|file)\]/.test(content) && messagePreview(content).toLowerCase().includes(text.trim().toLowerCase())));

/** Scrolls to a message in the chat on screen and lights it up for a moment. */
export function showMessage(id: string) {
  const row = [...document.querySelectorAll<HTMLElement>(`[data-message="${id}"]`)].find((element) => element.offsetParent);
  if (!row) return false;
  row.scrollIntoView({ block: "center" });
  row.classList.add("found-message");
  setTimeout(() => row.classList.remove("found-message"), 2000);
  return true;
}

/** A new message brings an archived chat back, unless it is muted. */
export const isArchived = (setting: ChatSetting | undefined, lastAt?: string) =>
  !!setting?.archived_at && (setting.muted || !lastAt || new Date(lastAt) <= new Date(setting.archived_at));
