/** What Aura Tokens buy. Prices and who owns what live in the database (20261227090000_pixel_shop_crews.sql). */
export type ShopKind = "name" | "title" | "sky";

export const SHOP_KINDS: { kind: ShopKind; name: string; about: string }[] = [
  { kind: "title", name: "Titles", about: "A few words under your name on your profile." },
  { kind: "name", name: "Name colours", about: "Your name in colour on your posts, reels and profile." },
  { kind: "sky", name: "Skies", about: "A moving background for your profile. It shows while you have no cover photo." },
];

/** Titles show their name; colours and skies are drawn by the class of the same id in index.css. */
export const SHOP_ITEMS: Record<string, { kind: ShopKind; name: string }> = {
  "title-kind": { kind: "title", name: "Kind Soul" },
  "title-night": { kind: "title", name: "Night Owl" },
  "title-maker": { kind: "title", name: "Dream Maker" },
  "title-main": { kind: "title", name: "Main Character" },
  "title-legend": { kind: "title", name: "Living Legend" },
  "title-glow": { kind: "title", name: "Born to Glow" },
  "name-ember": { kind: "name", name: "Ember" },
  "name-ocean": { kind: "name", name: "Ocean" },
  "name-bloom": { kind: "name", name: "Bloom" },
  "name-aurora": { kind: "name", name: "Aurora" },
  "name-gold": { kind: "name", name: "Pure Gold" },
  "sky-dusk": { kind: "sky", name: "Dusk" },
  "sky-deep": { kind: "sky", name: "Deep Sea" },
  "sky-galaxy": { kind: "sky", name: "Galaxy" },
};

export interface ShopItem { id: string; price: number; owned: boolean; wearing: boolean }

/** How a crew does together: what everyone in it who reached Glow gets when the month ends. */
export const CREW_BONUSES = [{ from: 60, tokens: 10 }, { from: 200, tokens: 25 }, { from: 600, tokens: 60 }];
export const nextCrewBonus = (total: number) => CREW_BONUSES.find((bonus) => bonus.from > total) ?? null;
