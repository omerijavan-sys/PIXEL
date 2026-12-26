import { useSyncExternalStore } from "react";
import { tr } from "@/lib/i18n";

/** Magic mode, as in Primegram X: Aurora goes gloriously silly, with a duck quack before she answers. */
const KEY = "pixel_aurora_magic";
const subs = new Set<() => void>();
export const magicOn = (): boolean => { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } };
export const setMagic = (on: boolean) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* private mode */ } subs.forEach((f) => f()); };
export const useMagic = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, magicOn, () => false);

export const sillyOpener = () => {
  const lines = [
    tr("If a pigeon opened a bank, would my money be paid in crumbs?"),
    tr("Quick question: do fish get wet, or are they just professionally damp?"),
    tr("Would you rather fight one horse-sized duck, or a hundred duck-sized horses?"),
    tr("Be honest: is cereal a soup that has given up?"),
  ];
  return lines[Math.floor(Math.random() * lines.length)];
};

let ctx: AudioContext | null = null;
let lastQuack = 0;
/** A duck quack made on the phone (two nasal, falling bursts). No sound file needed. */
export function quack(): void {
  if (Date.now() - lastQuack < 1800) return;
  lastQuack = Date.now();
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    if (ctx.state === "suspended") void ctx.resume();
    const c = ctx, t0 = c.currentTime;
    const burst = (at: number, base: number, len: number) => {
      const osc = c.createOscillator(); osc.type = "sawtooth";
      osc.frequency.setValueAtTime(base * 1.5, at);
      osc.frequency.exponentialRampToValueAtTime(base * 0.62, at + len);
      const f1 = c.createBiquadFilter(); f1.type = "bandpass"; f1.frequency.value = 1150; f1.Q.value = 5;
      const f2 = c.createBiquadFilter(); f2.type = "peaking"; f2.frequency.value = 2400; f2.gain.value = 9;
      const env = c.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(0.7, at + 0.015);
      env.gain.setValueAtTime(0.6, at + len * 0.7);
      env.gain.exponentialRampToValueAtTime(0.0001, at + len);
      osc.connect(f1).connect(f2).connect(env).connect(c.destination);
      osc.start(at); osc.stop(at + len + 0.02);
    };
    burst(t0, 330, 0.17);
    burst(t0 + 0.22, 300, 0.2);
  } catch { /* the sound is a bonus */ }
}

/** Shares one of Aurora's lines with the phone's share sheet, or copies it. */
export async function shareLine(line: string): Promise<"shared" | "copied" | "failed"> {
  const text = tr("Aurora on PIXEL said: \"{line}\"", { line: line.trim().slice(0, 240) });
  try {
    if (navigator.share) { await navigator.share({ text }); return "shared"; }
    await navigator.clipboard.writeText(text); return "copied";
  } catch { return "failed"; }
}
