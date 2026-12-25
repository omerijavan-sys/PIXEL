import { tr } from "@/lib/i18n";
/** Photo clean-up done on the device: nothing is uploaded and nobody's face is redrawn. */

/** Stretches light and dark to use the full range, lifts pale colours a little, then sharpens. Changes `data` in place. */
export function enhancePixels(data: Uint8ClampedArray, width: number, height: number) {
  const histogram = new Uint32Array(256);
  const luma = (i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  for (let i = 0; i < data.length; i += 4) histogram[Math.round(luma(i))]++;
  const cut = (width * height) / 200; // ignore the darkest and brightest 0.5%
  let low = 0;
  let high = 255;
  for (let sum = histogram[0]; sum <= cut && low < 255; sum += histogram[++low]);
  for (let sum = histogram[255]; sum <= cut && high > 0; sum += histogram[--high]);
  // Never more than 1.4x, so night shots and fog keep their mood.
  const gain = high > low ? Math.min(1.4, 255 / (high - low)) : 1;
  // Spreads out from the photo's own middle, kept inside black and white.
  const middle = ((low + high) / 2) * (1 - gain);
  const offset = high > low ? Math.max(-low * gain, Math.min(255 - high * gain, middle)) : 0;

  for (let i = 0; i < data.length; i += 4) {
    const y = luma(i);
    const spread = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    const colour = 1 + 0.18 * (1 - spread / 255); // already strong colours are left alone
    for (let c = 0; c < 3; c++) data[i + c] = (y + (data[i + c] - y) * colour) * gain + offset;
  }

  const source = data.slice();
  const row = width * 4;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * row + x * 4;
      for (let c = i; c < i + 3; c++) {
        const edge = source[c] * 4 - source[c - 4] - source[c + 4] - source[c - row] - source[c + row];
        if (Math.abs(edge) > 12) data[c] = source[c] + edge * 0.18; // small differences are noise
      }
    }
  }
}

export async function enhancePhoto(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(tr("This device can't edit photos"));
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  enhancePixels(pixels.data, canvas.width, canvas.height);
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/jpeg", 0.92);
}
