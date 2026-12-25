import { tr } from "@/lib/i18n";
/** What Aura Tokens buy. Prices and who owns what live in the database (20261227090000_pixel_shop_crews.sql). */
export type ShopKind = "name" | "title" | "sky";

export const SHOP_KINDS: { kind: ShopKind; name: string; about: string }[] = [
  { kind: "title", name: tr("Titles"), about: tr("A few words under your name on your profile.") },
  { kind: "name", name: tr("Name colours"), about: tr("Your name in colour on your posts, reels and profile.") },
  { kind: "sky", name: tr("Skies"), about: tr("A moving background for your profile. It shows while you have no cover photo.") },
];

/** Titles show their name; colours and skies are drawn by the class of the same id in index.css. */
export const SHOP_ITEMS: Record<string, { kind: ShopKind; name: string }> = {
  "title-kind": { kind: "title", name: tr("Kind Soul") },
  "title-night": { kind: "title", name: tr("Night Owl") },
  "title-maker": { kind: "title", name: tr("Dream Maker") },
  "title-main": { kind: "title", name: tr("Main Character") },
  "title-legend": { kind: "title", name: tr("Living Legend") },
  "title-glow": { kind: "title", name: tr("Born to Glow") },
  "name-ember": { kind: "name", name: tr("Ember") },
  "name-ocean": { kind: "name", name: tr("Ocean") },
  "name-bloom": { kind: "name", name: tr("Bloom") },
  "name-aurora": { kind: "name", name: tr("Aurora") },
  "name-gold": { kind: "name", name: tr("Pure Gold") },
  "sky-dusk": { kind: "sky", name: tr("Dusk") },
  "sky-deep": { kind: "sky", name: tr("Deep Sea") },
  "sky-galaxy": { kind: "sky", name: tr("Galaxy") },
};

export interface ShopItem { id: string; price: number; owned: boolean; wearing: boolean }

/** How a crew does together: what everyone in it who reached Glow gets when the month ends. */
export const CREW_BONUSES = [{ from: 60, tokens: 10 }, { from: 200, tokens: 25 }, { from: 600, tokens: 60 }];
export const nextCrewBonus = (total: number) => CREW_BONUSES.find((bonus) => bonus.from > total) ?? null;
