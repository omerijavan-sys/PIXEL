import { IS_PLAY } from "@/lib/play";
import { Capacitor, registerPlugin } from "@capacitor/core";

export type AppPermission = "media" | "camera" | "microphone" | "notifications" | "location";
type Status = Partial<Record<AppPermission, "granted" | "denied">>;

const AppPermissions = registerPlugin<{
  check(o: { permissions: AppPermission[] }): Promise<Status>;
  request(o: { permissions: AppPermission[] }): Promise<Status>;
}>("AppPermissions");

// The Play copy uses the system photo picker and approximate location, so it never asks for the gallery.
export const ALL_PERMISSIONS: AppPermission[] = IS_PLAY ? ["camera", "microphone", "notifications"] : ["media", "camera", "microphone", "notifications", "location"];
export const isNativeApp = () => Capacitor.isNativePlatform();

export async function checkPermissions(list: AppPermission[] = ALL_PERMISSIONS): Promise<Status> {
  if (!isNativeApp()) return {};
  try { return await AppPermissions.check({ permissions: list }); } catch { return {}; }
}

/** Shows Android's own permission dialogs for each permission that is not granted yet. */
export async function requestPermissions(list: AppPermission[] = ALL_PERMISSIONS): Promise<Status> {
  if (!isNativeApp()) return {};
  try { return await AppPermissions.request({ permissions: list }); } catch (error) {
    console.error("[permissions] request failed", error);
    return {};
  }
}
