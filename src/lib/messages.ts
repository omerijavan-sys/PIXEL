import { tr } from "@/lib/i18n";

/** A message in a few words, for lists, quotes and notifications. Photos, GIFs and voice notes are stored as "[kind]link".
 *  Pass false for text that is saved for someone else, who may use another language. */
export function messagePreview(content: string, translated = true) {
  const kind = content.match(/^\[(gif|image|video|voice)\]/)?.[1];
  if (!kind) return content;
  const name = { gif: "GIF", image: "Photo", video: "Video", voice: "Voice message" }[kind]!;
  return translated ? tr(name) : name;
}

const EDIT_FOR = 15 * 60 * 1000;

/** Your own text can be changed for 15 minutes. The database enforces the same. */
export const canEdit = (message: { content: string; created_at: string }, now = Date.now()) =>
  messagePreview(message.content) === message.content && now - new Date(message.created_at).getTime() < EDIT_FOR;
