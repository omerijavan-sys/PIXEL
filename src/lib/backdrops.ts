import { tr } from "@/lib/i18n";

/** Backgrounds for posts that are only text. The key is stored with the post; the database accepts any plain word,
 *  so an app that doesn't know a newer one shows the text without it. White text stays readable on all of them. */
export const BACKDROPS = [
  { key: "nebula", name: tr("Nebula"), css: "radial-gradient(120% 90% at 15% 10%, #7e22ce 0%, transparent 55%), radial-gradient(110% 90% at 90% 90%, #be185d 0%, transparent 55%), #1a0b2e" },
  { key: "dusk", name: tr("Dusk##backdrop"), css: "linear-gradient(160deg, #312e81 0%, #9d174d 60%, #c2410c 100%)" },
  { key: "tide", name: tr("Tide"), css: "radial-gradient(120% 100% at 80% 0%, #0e7490 0%, transparent 60%), linear-gradient(180deg, #0b2545, #06141f)" },
  { key: "canopy", name: tr("Canopy"), css: "radial-gradient(110% 90% at 20% 100%, #047857 0%, transparent 60%), linear-gradient(140deg, #052e2b, #0f3d2e)" },
  { key: "ember", name: tr("Embers"), css: "radial-gradient(100% 90% at 50% 110%, #ea580c 0%, #991b1b 45%, transparent 80%), #170707" },
  { key: "steel", name: tr("Steel"), css: "linear-gradient(135deg, #111827 0%, #374151 50%, #111827 100%)" },
  { key: "royal", name: tr("Royal"), css: "linear-gradient(135deg, #1e1b4b 0%, #4338ca 55%, #1e1b4b 100%)" },
  { key: "ink", name: tr("Ink"), css: "radial-gradient(90% 70% at 50% 0%, #27272a 0%, transparent 70%), #050505" },
] as const;

/** Longer texts are easier to read without a background. */
export const BACKDROP_MAX = 220;

export const backdropOf = (key: string | null | undefined, text: string) =>
  text.trim().length <= BACKDROP_MAX ? BACKDROPS.find((backdrop) => backdrop.key === key) : undefined;
/** Short words show bigger. */
export const backdropTextSize = (text: string) => (text.length <= 60 ? "text-3xl" : text.length <= 130 ? "text-2xl" : "text-xl");
