import { monthName, stageOf, type StageId } from "@/lib/aura";
import { tr } from "@/lib/i18n";

export interface Recap {
  month: string; done: boolean; aura: number; stage: StageId; place: number | null; tokens: number | null; crew: string | null; people: number;
  posts: number; reactions: number; comments: number; followers: number; gifts: number;
  supporters: { id: string; username: string; avatar_url: string | null }[];
}

/** The line under the stage, on the page and in the picture. */
export const recapLine = (recap: Recap) => recap.people === 0 ? tr("A quiet month. The next one is yours.")
  : (recap.people === 1 ? (recap.place && recap.place <= 3 ? tr("{aura} Aura from {people} person, number {place} in the league", { aura: recap.aura, people: recap.people, place: recap.place }) : tr("{aura} Aura from {people} person", { aura: recap.aura, people: recap.people })) : (recap.place && recap.place <= 3 ? tr("{aura} Aura from {people} people, number {place} in the league", { aura: recap.aura, people: recap.people, place: recap.place }) : tr("{aura} Aura from {people} people", { aura: recap.aura, people: recap.people })));

const count = (n: number, one: string, many = `${one}s`): [string, string] => [n.toLocaleString(), n === 1 ? one : many];
export const recapNumbers = (recap: Recap) => [
  count(recap.reactions, "reaction"), count(recap.comments, "comment"), count(recap.followers, "new follower"), count(recap.gifts, tr("Aura gift")),
];

/** Draws a story-shaped picture of someone's month. It names nobody else, so it is safe to share anywhere. */
export async function drawRecap(recap: Recap, username: string): Promise<Blob> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const c = canvas.getContext("2d")!;
  const { name, colours: [light, deep] } = stageOf(recap.stage);
  const glow = (x: number, y: number, r: number, inner: string, outer = "transparent") => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    c.fillStyle = g;
    c.fillRect(0, 0, 1080, 1920);
  };
  c.fillStyle = "#0b0714";
  c.fillRect(0, 0, 1080, 1920);
  c.globalAlpha = 0.45;
  glow(150, 300, 800, "#6d28d9", "#6d28d900");
  glow(950, 1500, 800, "#be185d", "#be185d00");
  c.globalAlpha = 1;
  glow(540, 700, 470, `${light}aa`, `${deep}00`);
  const orb = c.createRadialGradient(480, 620, 10, 540, 700, 230);
  orb.addColorStop(0, "#ffffff");
  orb.addColorStop(0.35, light);
  orb.addColorStop(1, deep);
  c.fillStyle = orb;
  c.beginPath();
  c.arc(540, 700, 230, 0, Math.PI * 2);
  c.fill();

  c.textAlign = "center";
  const write = (text: string, y: number, size: number, weight = 700, colour = "#fff", x = 540, room = 960) => {
    do c.font = `${weight} ${size}px Inter, system-ui, sans-serif`; while (c.measureText(text).width > room && (size -= 2) > 20);
    c.fillStyle = colour;
    c.fillText(text, x, y);
  };
  write(`@${username}`, 190, 52, 600, "#d4d4d8");
  write(`${monthName(recap.month, true)}`, 290, 84, 800);
  c.shadowColor = "#000a";
  c.shadowBlur = 30;
  write(String(recap.aura), 750, 150, 900, "#fff", 540, 400);
  c.shadowBlur = 0;
  write(name, 1130, 130, 900, light);
  write(recapLine(recap), 1215, 46, 500, "#e4e4e7");
  if (recap.crew) write(`with ${recap.crew}`, 1285, 42, 500, "#a1a1aa");
  recapNumbers(recap).forEach(([number, label], i) => {
    const x = i % 2 ? 790 : 290;
    const y = 1430 + Math.floor(i / 2) * 170;
    write(number, y, 80, 800, "#fff", x, 420);
    write(label, y + 52, 38, 500, "#a1a1aa", x, 420);
  });
  write(tr("PIXEL Aura Seasons"), 1840, 44, 700, "#c4b5fd");
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error(tr("Could not draw the picture"))), "image/png"));
}
