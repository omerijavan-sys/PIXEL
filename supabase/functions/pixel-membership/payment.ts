/** PIXEL's plan payments. Kept free of Deno so it can be unit tested. */
export const REFERENCE = /^px_[0-9a-f]{32}$/;

const encode = (text: string) => new TextEncoder().encode(text);

/** Whether this body really came from Paystack: it signs every message with the account's secret key. */
export async function signedByPaystack(secret: string, body: string, signature: string) {
  const key = await crypto.subtle.importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["verify"]);
  const bytes = /^[0-9a-f]{128}$/i.test(signature) ? Uint8Array.from(signature.match(/../g)!, (pair) => parseInt(pair, 16)) : new Uint8Array();
  return crypto.subtle.verify("HMAC", key, bytes, encode(body));
}

/** Where to send someone after paying. Anything but PIXEL's own pages is ignored. */
export function returnUrl(value: unknown, fallback: string) {
  try {
    const url = new URL(String(value));
    const own = url.origin === new URL(fallback).origin && url.pathname.startsWith(new URL(fallback).pathname.replace(/premium$/, ""));
    const dev = url.hostname === "localhost" && url.protocol === "http:";
    if (own || dev) return url.href;
  } catch { /* not a URL */ }
  return fallback;
}

/** What Paystack said about a payment, or null while it isn't a finished payment in shillings. */
export function paidAmount(reference: string, data: { reference?: unknown; status?: unknown; currency?: unknown; amount?: unknown } | null) {
  if (!data || data.reference !== reference || data.status !== "success" || data.currency !== "KES") return null;
  const amount = Number(data.amount) / 100;
  return Number.isFinite(amount) ? amount : null;
}
