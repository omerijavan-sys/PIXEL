// Checks a post's caption and photos before it is published.
// Google Gemini looks at the photo and caption; Groq reads the caption if Gemini is unavailable.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { ownImages, readVerdict, RULES, type Verdict } from "./check.ts";

const MEDIA_BASE = Deno.env.get("PIXEL_MEDIA_URL") ?? "https://pixel-media.omerijavan.workers.dev";
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_TOTAL = 30 * 1024 * 1024;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Best effort per instance, so one person can't use up the shared allowance.
const hits = new Map<string, number[]>();
function tooMany(id: string) {
  const now = Date.now();
  const recent = (hits.get(id) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(id, recent);
  return recent.length > 15;
}

async function loadImage(url: string): Promise<string | null> {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  const type = res.headers.get("content-type")?.split(";")[0] ?? "";
  return `data:${/^image\/(jpeg|png|webp|gif)$/.test(type) ? type : "image/jpeg"};base64,${encodeBase64(bytes)}`;
}

async function ask(name: string, url: string, key: string, model: string, caption: string, images: string[]): Promise<Verdict | null> {
  const text = `Caption:\n${JSON.stringify(caption)}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: RULES },
          { role: "user", content: images.length ? [{ type: "text", text }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))] : text },
        ],
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(images.length > 1 ? 25_000 : 12_000),
    });
    const verdict = res.ok ? readVerdict(await res.json()) : null;
    if (!verdict) console.error(`post-safety-check: ${name} gave no verdict (${res.status})`);
    return verdict;
  } catch (e) {
    console.error(`post-safety-check: ${name} failed`, e instanceof Error ? e.name : "unknown");
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: { user } } = await supabase.auth.getUser(authorization.slice(7));
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (tooMany(user.id)) return json({ error: "Too many checks. Try again in a minute." }, 429);

  const body = await req.json().catch(() => null) as { caption?: unknown; imageUrl?: unknown; imageUrls?: unknown } | null;
  const caption = typeof body?.caption === "string" ? body.caption.slice(0, 5000) : "";
  const urls = ownImages(body?.imageUrls ?? body?.imageUrl, user.id, MEDIA_BASE);
  if (!urls) return json({ error: "Not your photo" }, 400);
  if (!caption.trim() && !urls.length) return json({ safe: true, category: "none", reason: "" });

  // One at a time, and never more in memory than the function can hold.
  const images: string[] = [];
  let size = 0;
  for (const url of urls) {
    const image = await loadImage(url).catch(() => null);
    if (!image || size + image.length > MAX_TOTAL) continue;
    images.push(image);
    size += image.length;
  }
  const gemini = Deno.env.get("GEMINI_API_KEY");
  const groq = Deno.env.get("GROQ_API_KEY");
  let verdict = gemini && (images.length || caption.trim())
    ? await ask("gemini", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", gemini, Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-lite-latest", caption, images)
    : null;
  let photoChecked = Boolean(verdict && urls.length && images.length === urls.length);
  if (!verdict && groq && caption.trim()) {
    verdict = await ask("groq", "https://api.groq.com/openai/v1/chat/completions", groq, "openai/gpt-oss-20b", caption, []);
    photoChecked = false;
  }
  return verdict ? json({ ...verdict, photo_checked: photoChecked }) : json({ error: "Safety check unavailable" }, 503);
});
