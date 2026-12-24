/** PIXEL's own plans. Prices come from the database; the words live here. */
export type PlanId = "spark" | "nova" | "eclipse";
export type Effect = "pulse" | "orbit" | "corona";

export const PLANS: { id: PlanId; name: string; level: number; tagline: string; perks: string[] }[] = [
  { id: "spark", name: "Spark", level: 1, tagline: "Get noticed", perks: [
    "The Spark badge next to your name", "Your own colour around your profile photo", "Pulse: your photo glows softly",
  ] },
  { id: "nova", name: "Nova", level: 2, tagline: "For people who create", perks: [
    "The Nova badge", "Orbit: light circles your photo", "Videos in 1080p", "Schedule posts up to 30 days ahead", "Insights on followers, reactions and reel views", "Everything in Spark",
  ] },
  { id: "eclipse", name: "Eclipse", level: 3, tagline: "Impossible to miss", perks: [
    "The Eclipse badge", "Corona: a burning ring around your photo", "A living sky behind your profile when you have no cover photo", "Everything in Nova",
  ] },
];
export const planName = (id: string | null | undefined) => PLANS.find((plan) => plan.id === id)?.name ?? "";
export const planLevel = (id: string | null | undefined) => PLANS.find((plan) => plan.id === id)?.level ?? 0;

export const EFFECTS: { id: Effect; name: string; level: number }[] = [
  { id: "pulse", name: "Pulse", level: 1 }, { id: "orbit", name: "Orbit", level: 2 }, { id: "corona", name: "Corona", level: 3 },
];
export const COLOURS = ["#0866FF", "#7C4DFF", "#E91E63", "#FF5722", "#E8A800", "#22C55E", "#06B6D4", "#F43F5E", "#A855F7", "#94A3B8"];

/** Whole days left, counting a part of a day as one. 0 when it has ended. */
export const daysLeft = (until: string, now = Date.now()) => Math.max(0, Math.ceil((new Date(until).getTime() - now) / 86400000));
