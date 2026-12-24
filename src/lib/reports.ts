export const REPORT_REASONS = {
  spam: "Spam",
  harassment: "Harassment or bullying",
  hate: "Hate speech",
  nudity: "Nudity or sexual content",
  child_safety: "A child is in danger or being exploited",
  self_harm: "Self-harm or suicide",
  violence: "Violence or dangerous content",
  scam: "Scam or fraud",
  impersonation: "Pretending to be someone else",
  intellectual_property: "Uses my work without permission",
  other: "Something else",
} as const;

/** What can be reported, matching report_content() in the database. */
export const REPORT_TYPES = {
  profile: "profile", post: "post", reel: "reel", story: "story", comment: "comment", reel_comment: "comment",
  message: "message", group_message: "message", listing: "listing", job: "job", fundraiser: "fundraiser",
  event: "event", page: "page", group: "group", crew: "crew", group_post: "post",
  live_stream: "live stream", live_message: "message",
} as const;
export type ReportType = keyof typeof REPORT_TYPES;

export const reasonLabel = (reason: string) => (REPORT_REASONS as Record<string, string>)[reason] ?? reason;
export const typeLabel = (type: string) => (REPORT_TYPES as Record<string, string>)[type] ?? type;
