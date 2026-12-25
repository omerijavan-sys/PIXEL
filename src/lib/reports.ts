import { tr } from "@/lib/i18n";
export const REPORT_REASONS = {
  spam: tr("Spam"),
  harassment: tr("Harassment or bullying"),
  hate: tr("Hate speech"),
  nudity: tr("Nudity or sexual content"),
  child_safety: tr("A child is in danger or being exploited"),
  self_harm: tr("Self-harm or suicide"),
  violence: tr("Violence or dangerous content"),
  scam: tr("Scam or fraud"),
  impersonation: tr("Pretending to be someone else"),
  intellectual_property: tr("Uses my work without permission"),
  other: tr("Something else"),
} as const;

/** What can be reported, matching report_content() in the database. */
export const REPORT_TYPES = {
  profile: "profile", post: "post", reel: "reel", story: "story", comment: "comment", reel_comment: "comment", community_comment: "comment",
  message: "message", group_message: "message", listing: "listing", job: "job", fundraiser: "fundraiser",
  event: "event", page: "page", group: "group", crew: "crew", group_post: "post", page_post: "post",
  live_stream: "live stream", live_replay: "live replay", live_message: "message", series: "series", song: "song",
} as const;
export type ReportType = keyof typeof REPORT_TYPES;

export const reasonLabel = (reason: string) => (REPORT_REASONS as Record<string, string>)[reason] ?? reason;
export const typeLabel = (type: string) => (REPORT_TYPES as Record<string, string>)[type] ?? type;
