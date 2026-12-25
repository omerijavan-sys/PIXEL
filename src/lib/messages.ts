import { tr } from "@/lib/i18n";

/** How long messages can stay in a chat, in seconds. The database accepts only these. */
export const CHAT_TIMERS = [0, 86400, 604800, 7776000] as const;
export const timerName = (seconds: number) =>
  seconds === 86400 ? tr("24 hours") : seconds === 604800 ? tr("7 days") : seconds === 7776000 ? tr("90 days") : tr("Off");

// ── Documents: "[file]link|size|name" ───────────────────────────────────────
export const DOCUMENT_TYPES = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "txt", "csv", "epub"];
export type ChatFile = { url: string; size: number; name: string };

export function readFile(content: string): ChatFile | null {
  const parts = content.match(/^\[file\]([^|]+)\|(\d+)\|([^|]+)$/);
  return parts && { url: parts[1], size: Number(parts[2]), name: parts[3] };
}
/** A name that is safe to keep in the message: one line, no "|", and short, with its ending kept. */
export function documentName(name: string) {
  const clean = name.replace(/[|\p{Cc}\p{Bidi_Control}]+/gu, " ").trim();
  const ending = clean.match(/\.[^.]{1,5}$/)?.[0] ?? "";
  return clean.length <= 120 ? clean : clean.slice(0, 120 - ending.length).trim() + ending;
}
export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

// ── Polls: "[poll]{q, options, many}" ──────────────────────────────────────
export type ChatPollData = { q: string; options: string[]; many: boolean };

export function readPoll(content: string): ChatPollData | null {
  if (!content.startsWith("[poll]")) return null;
  try {
    const poll = JSON.parse(content.slice(6)) as ChatPollData;
    return typeof poll.q === "string" && Array.isArray(poll.options) && poll.options.every((option) => typeof option === "string") ? poll : null;
  } catch {
    return null;
  }
}
/** The poll as it is sent, or null while it isn't ready: a question and 2 to 10 different options. */
export function writePoll(q: string, options: string[], many: boolean) {
  const filled = options.map((option) => option.trim()).filter(Boolean);
  if (!q.trim() || filled.length < 2 || filled.length > 10 || new Set(filled.map((option) => option.toLowerCase())).size !== filled.length) return null;
  return `[poll]${JSON.stringify({ q: q.trim(), options: filled, many })}`;
}

// ── Notices: lines the database writes, such as "Group photo changed" ───────
export const isNotice = (content: string) => content.startsWith("[notice]");

/** `name` is who did it; without one, just what happened. */
export function noticeText(content: string, name?: string) {
  const [kind, ...rest] = content.slice(8).split("|");
  const value = rest.join("|");
  if (kind === "name") return name ? tr("Group renamed to “{title}” by {name}", { title: value, name }) : tr("Group renamed to “{title}”", { title: value });
  if (kind === "photo") return name ? tr("Group photo changed by {name}", { name }) : tr("Group photo changed");
  if (kind === "nophoto") return name ? tr("Group photo removed by {name}", { name }) : tr("Group photo removed");
  if (kind === "about") return name ? tr("Group description changed by {name}", { name }) : tr("Group description changed");
  const time = timerName(Number(value)).toLowerCase();
  if (kind === "timer" && Number(value)) return name ? tr("New messages disappear after {time}. Set by {name}", { time, name }) : tr("New messages disappear after {time}", { time });
  if (kind === "timer") return name ? tr("Disappearing messages turned off by {name}", { name }) : tr("Disappearing messages turned off");
  return tr("This chat was changed");
}

/** A message in a few words, for lists, quotes and notifications. Photos, GIFs and voice notes are stored as "[kind]link".
 *  Pass false for text that is saved for someone else, who may use another language. */
export function messagePreview(content: string, translated = true) {
  if (isNotice(content)) return noticeText(content);
  const file = readFile(content);
  if (file) return `📎 ${file.name}`;
  const poll = readPoll(content);
  if (poll) return `📊 ${poll.q}`;
  const kind = content.match(/^\[(gif|image|video|voice)\]/)?.[1];
  if (!kind) return content;
  const name = { gif: "GIF", image: "Photo", video: "Video", voice: "Voice message" }[kind]!;
  return translated ? tr(name) : name;
}

const EDIT_FOR = 15 * 60 * 1000;

/** Your own text can be changed for 15 minutes. The database enforces the same. */
export const canEdit = (message: { content: string; created_at: string }, now = Date.now()) =>
  messagePreview(message.content) === message.content && now - new Date(message.created_at).getTime() < EDIT_FOR;
