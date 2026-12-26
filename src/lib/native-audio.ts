import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

/**
 * PIXEL's own Android player (PixelAudioPlugin.java + PixelAudioService.java): it plays songs PIXEL may stream
 * directly (Audius and PIXEL uploads) in a media service, so they keep playing with the app closed or the
 * screen off, with controls on the lock screen and in the notification. YouTube songs never go here.
 */
export type NativeSong = { id: string; url: string; title: string; artist: string; art?: string };
export type NativeState = {
  playing: boolean; id: string | null; index: number; position: number; duration: number; ended: boolean;
  /** The song itself, so the app can show it again after it was closed and reopened. */
  title?: string; artist?: string; art?: string; url?: string;
};

interface PixelAudioPlugin {
  setQueue(options: { songs: NativeSong[]; index: number }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(options: { seconds: number }): Promise<void>;
  stop(): Promise<void>;
  getState(): Promise<NativeState>;
  addListener(event: "state", fn: (state: NativeState) => void): Promise<PluginListenerHandle>;
  addListener(event: "error", fn: (e: { message: string; id: string | null }) => void): Promise<PluginListenerHandle>;
}

export const PixelAudio = registerPlugin<PixelAudioPlugin>("PixelAudio");

export const nativeAudioAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("PixelAudio");
