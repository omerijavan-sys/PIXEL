/**
 * A GIF message is stored as "[gif]link". The picker adds the GIF's shape to the link as "#w=..&h=..",
 * which the browser never sends, so chats can give it the right space before it loads.
 */
export function gifWithSize(url: string, width?: number, height?: number) {
  if (!width || !height || width <= 0 || height <= 0) return url;
  return `${url.split("#")[0]}#w=${Math.round(width)}&h=${Math.round(height)}`;
}

/** Width divided by height, if the link says, or null. */
export function gifRatio(url: string) {
  const match = url.match(/#w=(\d+)&h=(\d+)$/);
  if (!match) return null;
  const ratio = Number(match[1]) / Number(match[2]);
  return Number.isFinite(ratio) && ratio > 0 ? Math.min(4, Math.max(0.25, ratio)) : null;
}

/** How big a GIF shows in a chat: up to 15rem wide and 20rem tall, never past most of a phone's width. */
export function gifBox(ratio: number) {
  return { width: `min(15rem, 65vw, ${(20 * ratio).toFixed(2)}rem)`, aspectRatio: String(ratio) };
}
