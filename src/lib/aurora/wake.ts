import { IS_PLAY } from "@/lib/play";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { IS_LITE } from "@/lib/lite";

/**
 * "Hey Aurora": an offline keyword spotter in the full PIXEL Android app. It only listens while the person has
 * turned it on in Settings and PIXEL is open on screen, and it never records or uploads anything.
 */
type WakePlugin = {
  start(): Promise<{ listening: boolean; downloading: boolean }>;
  stop(): Promise<void>;
  addListener(event: "wake", cb: () => void): Promise<PluginListenerHandle>;
  addListener(event: "status", cb: (e: { status: string }) => void): Promise<PluginListenerHandle>;
};
export const AuroraWake = registerPlugin<WakePlugin>("AuroraWake");

const KEY = "pixel_aurora_wake";
export const wakeSupported = () => !IS_LITE && !IS_PLAY && Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("AuroraWake");
export const wakeEnabled = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
export function setWakeEnabled(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ }
  window.dispatchEvent(new Event("pixel:aurora-wake-toggle"));
}

/** Opens Aurora's voice mode from anywhere in the app. */
export const openAuroraVoice = (woken = false) => window.dispatchEvent(new CustomEvent("pixel:aurora-voice", { detail: { woken } }));
