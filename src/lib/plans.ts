import { tr } from "@/lib/i18n";
/** PIXEL's own plans. Prices come from the database; the words live here. */
export type PlanId = "spark" | "nova" | "eclipse";
export type Effect = "pulse" | "orbit" | "corona";

export const PLANS: { id: PlanId; name: string; level: number; tagline: string; perks: string[] }[] = [
  { id: "spark", name: tr("Spark"), level: 1, tagline: tr("Get noticed"), perks: [
    tr("The Spark badge next to your name"), tr("Your own colour around your profile photo"), tr("Pulse: your photo glows softly"),
  ] },
  { id: "nova", name: tr("Nova"), level: 2, tagline: tr("For people who create"), perks: [
    tr("The Nova badge"), tr("Orbit: light circles your photo"), tr("Videos in 1080p"), tr("Schedule posts up to 30 days ahead"), tr("Insights on followers, reactions and reel views"), tr("Everything in Spark"),
  ] },
  { id: "eclipse", name: tr("Eclipse"), level: 3, tagline: tr("Impossible to miss"), perks: [
    tr("The Eclipse badge"), tr("Corona: a burning ring around your photo"), tr("A living sky behind your profile when you have no cover photo"), tr("Everything in Nova"),
  ] },
];
/** Bought once each time: Aura Tokens, and Blue Verified (the blue badge, a looping profile video and everything in the plans, for some days). Prices come from paid_extras. */
export type PaidExtra = { id: string; kind: "tokens" | "blue_verified"; tokens: number | null; days: number | null; price_kes: number };
export const BLUE_VIDEO_SECONDS = 10;

export const planName = (id: string | null | undefined) => PLANS.find((plan) => plan.id === id)?.name ?? "";
export const planLevel = (id: string | null | undefined) => PLANS.find((plan) => plan.id === id)?.level ?? 0;

export const EFFECTS: { id: Effect; name: string; level: number }[] = [
  { id: "pulse", name: tr("Pulse"), level: 1 }, { id: "orbit", name: tr("Orbit"), level: 2 }, { id: "corona", name: tr("Corona"), level: 3 },
];
export const COLOURS = ["#0866FF", "#7C4DFF", "#E91E63", "#FF5722", "#E8A800", "#22C55E", "#06B6D4", "#F43F5E", "#A855F7", "#94A3B8"];

/** Whole days left, counting a part of a day as one. 0 when it has ended. */
export const daysLeft = (until: string, now = Date.now()) => Math.max(0, Math.ceil((new Date(until).getTime() - now) / 86400000));
