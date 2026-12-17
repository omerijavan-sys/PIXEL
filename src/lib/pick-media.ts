import { Capacitor } from "@capacitor/core";

/**
 * On Android/iOS the WebView's <input type="file"> opens the system "Open files" browser.
 * Intercept those inputs when they only accept photos/videos and open the gallery
 * (Android photo picker) instead, then hand the picked files back to the input.
 */
export function installNativeMediaPicker() {
  if (!Capacitor.isNativePlatform() || typeof document === "undefined") return;

  document.addEventListener(
    "click",
    (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
      const accept = (input.accept || "").toLowerCase();
      const mediaOnly = accept.length > 0 && accept.split(",").every((a) => /^(image|video)\//.test(a.trim()));
      if (!mediaOnly) return;
      event.preventDefault();
      event.stopPropagation();
      void pickIntoInput(input, accept);
    },
    true,
  );
}

async function pickIntoInput(input: HTMLInputElement, accept: string) {
  try {
    const { FilePicker } = await import("@capawesome/capacitor-file-picker");
    const hasImage = accept.includes("image/");
    const hasVideo = accept.includes("video/");
    const limit = input.multiple ? 10 : 1;
    const result = hasImage && hasVideo
      ? await FilePicker.pickMedia({ limit })
      : hasVideo
        ? await FilePicker.pickVideos({ limit })
        : await FilePicker.pickImages({ limit });
    const transfer = new DataTransfer();
    for (const picked of result.files) {
      if (!picked.path) continue;
      const response = await fetch(Capacitor.convertFileSrc(picked.path));
      const blob = await response.blob();
      const type = picked.mimeType || blob.type;
      transfer.items.add(new File([blob], picked.name || `media-${Date.now()}`, { type }));
    }
    if (!transfer.files.length) return;
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (error) {
    // Cancelling the picker rejects; real failures are logged.
    const message = error instanceof Error ? error.message : String(error);
    if (!/cancel/i.test(message)) console.error("[media-picker] failed", error);
  }
}
