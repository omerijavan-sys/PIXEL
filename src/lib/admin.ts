import { reasonLabel, typeLabel } from "@/lib/reports";

export type TeamRole = "owner" | "admin" | "moderator";
export const TEAM_ROLES: { role: TeamRole; label: string; can: string }[] = [
  { role: "owner", label: "Owner", can: "Everything, including choosing the team" },
  { role: "admin", label: "Admin", can: "Everything except choosing the team" },
  { role: "moderator", label: "Moderator", can: "Reports, appeals and suspending members" },
];
const RANK: Record<TeamRole, number> = { moderator: 1, admin: 2, owner: 3 };
export const atLeast = (role: TeamRole, needs: TeamRole) => RANK[role] >= RANK[needs];
export const roleLabel = (role: string) => TEAM_ROLES.find((r) => r.role === role)?.label ?? role;

export const ADMIN_SECTIONS: { to: string; label: string; needs: TeamRole }[] = [
  { to: "/admin", label: "Overview", needs: "moderator" },
  { to: "/admin/members", label: "Members", needs: "moderator" },
  { to: "/admin/reports", label: "Moderation", needs: "moderator" },
  { to: "/admin/plans", label: "Plans", needs: "admin" },
  { to: "/admin/aura", label: "Aura", needs: "admin" },
  { to: "/admin/verification", label: "Verification", needs: "admin" },
  { to: "/admin/announcements", label: "Announcements", needs: "admin" },
  { to: "/admin/team", label: "Team", needs: "admin" },
  { to: "/admin/log", label: "Log", needs: "admin" },
];

export const SUSPENSIONS: { label: string; days: number | null }[] = [
  { label: "1 day", days: 1 }, { label: "7 days", days: 7 }, { label: "30 days", days: 30 }, { label: "Until lifted", days: null },
];

/** One line for the log, such as "removed a post by". The person's name follows when there is one. */
export function describeAction(entry: { action: string; content_type: string | null; note: string | null }) {
  const thing = entry.content_type ? typeLabel(entry.content_type) : "report";
  switch (entry.action) {
    case "remove": return `removed a ${thing} by`;
    case "dismiss": return `dismissed a report about a ${thing} by`;
    case "suspend": return "suspended";
    case "lift_suspension": return "lifted the suspension of";
    case "accept_appeal": return "accepted the appeal of";
    case "decline_appeal": return "declined the appeal of";
    case "set_role": return "changed the role of";
    case "give_plan": return "gave a plan to";
    case "end_plan": return "ended the plan of";
    case "verify": return "verified";
    case "unverify": return "removed the Verified badge of";
    case "decline_verification": return "declined the Verified request of";
    case "bar_aura": return "took out of Aura Seasons";
    case "unbar_aura": return "let back into Aura Seasons";
    case "end_crew": return "ended the crew led by";
    case "give_tokens": return "gave Aura Tokens to";
    case "announce": return "posted an announcement";
    case "end_announcement": return "ended an announcement";
    default: return entry.action.replace(/_/g, " ");
  }
}

/** Notes start with a report reason's short name when someone was suspended from the member list. */
export const describeNote = (note: string) => {
  const [reason, ...rest] = note.split(", ");
  return [reasonLabel(reason), ...rest].join(", ");
};

/** How this week compares with the one before, in words. */
export function compareWeeks(now: number, before: number) {
  if (now === before) return "same as the week before";
  return `${now > before ? "up" : "down"} from ${before.toLocaleString()} the week before`;
}
