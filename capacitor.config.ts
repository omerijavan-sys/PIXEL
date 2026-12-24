import type { CapacitorConfig } from '@capacitor/cli';

// PIXEL_LITE=true builds PIXEL Lite (see .github/workflows/android-lite-apk.yml).
const lite = process.env.PIXEL_LITE === "true";

const config: CapacitorConfig = {
  appId: lite ? "com.pixel.lite" : "com.pixel.social",
  appName: lite ? "PIXEL Lite" : "PIXEL",
  webDir: "dist",
  backgroundColor: "#0D0D12",
  android: { backgroundColor: "#0D0D12" },
};

export default config;
