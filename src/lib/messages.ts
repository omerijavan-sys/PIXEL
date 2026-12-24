/** A message in a few words, for lists, quotes and notifications. Photos, GIFs and voice notes are stored as "[kind]link". */
export function messagePreview(content: string) {
  const kind = content.match(/^\[(gif|image|video|voice)\]/)?.[1];
  return kind ? { gif: "GIF", image: "Photo", video: "Video", voice: "Voice message" }[kind]! : content;
}

const EDIT_FOR = 15 * 60 * 1000;

/** Your own text can be changed for 15 minutes. The database enforces the same. */
export const canEdit = (message: { content: string; created_at: string }, now = Date.now()) =>
  messagePreview(message.content) === message.content && now - new Date(message.created_at).getTime() < EDIT_FOR;
