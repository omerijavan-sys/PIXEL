import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { systemPrompt } from "./prompt.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const URL_ = Deno.env.get("SUPABASE_URL")!;

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type Msg = { role: "user" | "assistant"; content: string | Part[] };

/** Photos a person attached: at most two JPEG, PNG or WebP data URLs of up to about 1.5 MB each. */
const PHOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function cleanMessages(raw: unknown): { messages: Msg[]; photos: boolean } | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 40) return null;
  const out: Msg[] = [];
  let photos = false;
  for (const m of raw) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") return null;
    const content = m.content.trim().slice(0, 4000);
    const images = m.role === "user" && Array.isArray(m.images)
      ? m.images.filter((u: unknown): u is string => typeof u === "string" && u.length < 2_000_000 && PHOTO.test(u)).slice(0, 2) : [];
    if (images.length) {
      photos = true;
      out.push({ role: "user", content: [{ type: "text", text: content || "What is in this photo?" }, ...images.map((url: string) => ({ type: "image_url" as const, image_url: { url } }))] });
    } else if (content) out.push({ role: m.role, content });
  }
  return out.length && out[out.length - 1].role === "user" ? { messages: out.slice(-16), photos } : null;
}

/** Magic mode, the same as in Primegram X: Aurora goes gloriously silly, but stays kind and does real asks properly. */
const MAGIC = "MAGIC MODE is ON. Be gloriously silly: answer with confident, absurd, made-up nonsense in a deadpan, very short way (one or two sentences), the kind of line people would screenshot and share. " +
  "Often end with one ridiculous question back to the person. Never present the nonsense as real advice on health, money, safety, the law or news: if they ask something serious, answer it properly first, then add one silly line. " +
  "Keep it kind and clean: no jokes about anyone's tribe, religion, looks, illness or tragedy, and never invent facts about real people.";

/** Speech to text: Groq's Whisper first, then Gemini. Returns null if neither could. */
async function transcribe(audio: Blob): Promise<string | null> {
  const groq = Deno.env.get("GROQ_API_KEY");
  if (groq) {
    try {
      const form = new FormData();
      const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
      form.append("file", audio, `voice.${ext}`);
      form.append("model", "whisper-large-v3-turbo");
      form.append("response_format", "json");
      const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${groq}` }, body: form });
      if (r.ok) return String((await r.json()).text ?? "").trim();
      console.error("pixel-aurora: groq stt", r.status);
    } catch (e) { console.error("pixel-aurora: groq stt", e); }
  }
  const gem = Deno.env.get("GEMINI_API_KEY");
  if (gem) {
    try {
      const bytes = new Uint8Array(await audio.arrayBuffer());
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${gem}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [
          { text: "Write down exactly what is said in this recording, in the language spoken. Reply with the words only. If nothing is said, reply with nothing." },
          { inline_data: { mime_type: (audio.type || "audio/webm").split(";")[0], data: btoa(bin) } },
        ] }] }),
      });
      if (r.ok) return String((await r.json())?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
      console.error("pixel-aurora: gemini stt", r.status);
    } catch (e) { console.error("pixel-aurora: gemini stt", e); }
  }
  return null;
}

/** A reply from the first model that answers: Groq, then Gemini. */
async function reply(system: string, messages: Msg[], voice: boolean, photos = false): Promise<string | null> {
  const groq = Deno.env.get("GROQ_API_KEY"), gem = Deno.env.get("GEMINI_API_KEY");
  const tries = [
    // Groq's models here can't see photos, so a turn with photos goes to Gemini.
    !photos && groq && { url: "https://api.groq.com/openai/v1/chat/completions", key: groq, model: voice ? "openai/gpt-oss-20b" : "openai/gpt-oss-120b", extra: { reasoning_effort: "low", include_reasoning: false } },
    gem && { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: gem, model: "gemini-2.5-flash", extra: { reasoning_effort: "low" } },
  ].filter(Boolean) as { url: string; key: string; model: string; extra: Record<string, unknown> }[];
  for (const t of tries) {
    try {
      const r = await fetch(t.url, {
        method: "POST", headers: { Authorization: `Bearer ${t.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: t.model, messages: [{ role: "system", content: system }, ...messages], max_tokens: voice ? 600 : 900, temperature: 0.7, ...t.extra }),
      });
      if (!r.ok) { console.error("pixel-aurora: chat", t.model, r.status); continue; }
      const text = String((await r.json())?.choices?.[0]?.message?.content ?? "").trim();
      if (text) return text;
    } catch (e) { console.error("pixel-aurora: chat", t.model, e); }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "signed_out" }, 401);
    const user = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: claims } = await user.auth.getClaims(auth.slice(7));
    const uid = claims?.claims?.sub as string | undefined;
    if (!uid) return json({ error: "signed_out" }, 401);

    const type = req.headers.get("Content-Type") ?? "";
    if (type.startsWith("audio/") || type.startsWith("video/webm")) {
      // One spoken request. Check today's allowance first, count it once it's understood.
      const { data: allowance } = await user.schema("pixel").rpc("voice_allowance");
      if (allowance && allowance.allowed === false) return json({ error: "limit", ...allowance }, 429);
      const audio = await req.blob();
      if (audio.size < 800) return json({ text: "" });
      if (audio.size > 6_000_000) return json({ error: "too_long" }, 413);
      const text = await transcribe(audio);
      if (text === null) return json({ error: "stt_failed" }, 502);
      if (!text) return json({ text: "" });
      const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: used } = await admin.schema("pixel").rpc("use_voice_request", { _uid: uid });
      if (used && used.allowed === false) return json({ error: "limit", ...used }, 429);
      return json({ text, ...(used ?? {}) });
    }

    const body = await req.json().catch(() => ({}));
    const cleaned = cleanMessages(body?.messages);
    if (!cleaned) return json({ error: "bad_request" }, 400);
    const { messages, photos } = cleaned;
    const mode = body?.mode === "voice" ? "voice" : "text";
    const ctx = typeof body?.context === "object" && body.context ? body.context : {};
    const context = {
      page: typeof ctx.page === "string" ? ctx.page.slice(0, 40) : undefined,
      playing: typeof ctx.playing === "string" ? ctx.playing.slice(0, 120) : undefined,
      name: typeof ctx.name === "string" ? ctx.name.slice(0, 60) : undefined,
    };
    const system = systemPrompt(mode, context) + (body?.magic === true ? ` ${MAGIC}` : "");
    const text = await reply(system, messages, mode === "voice", photos);
    if (!text) return json({ error: "ai_unavailable" }, 502);
    return json({ reply: text });
  } catch (e) {
    console.error("pixel-aurora:", e);
    return json({ error: "server_error" }, 500);
  }
});
