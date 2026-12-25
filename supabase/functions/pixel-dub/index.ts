// What is said in a video, translated, as timed lines that the viewer's device speaks (src/lib/dub.ts).
//
// Signed-in people send { kind: "post" | "reel", id, lang }. The video is looked up with their own session, so only
// people who can see it can have it dubbed. Each video is listened to once and translated once per language; the
// results wait in video_dubs. claim_dub() shares out how many new ones can be made in a day.
//
// Groq's Whisper gets the sound of the video. Gemini, or Groq when it is busy, gets the words. Both are named in the
// Privacy Policy. Deployed with verify_jwt off, because the session is checked here with getUser.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { soundOf, TooLong, windowed } from "./audio.ts";
import { alreadyIn, heardLines, languageName, type Line, prompt, readAnswer } from "./lines.ts";

const SCHEMA = "pixel";
/** The only place videos are fetched from: people could write any other address into their own post. */
const MEDIA = /^https:\/\/pixel-media\.omerijavan\.workers\.dev\/m\/(posts|reels)\/[\w./-]+$/;
const GROQ_LIMIT = 24 * 1024 * 1024;
const MAX_VIDEO = 200 * 1024 * 1024;
const MAX_SECONDS = 20 * 60;
const BATCH = 50;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
/** Something to tell the viewer; the app shows it translated. */
class Sorry extends Error { constructor(message: string, readonly status = 422) { super(message); } }

async function listen(url: string): Promise<{ lines: Line[]; spoken: string | null }> {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) throw new Error("GROQ_API_KEY is missing");
  const head = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15000) });
  const size = Number(head.headers.get("content-length"));
  if (!head.ok || !size) throw new Error(`Video ${head.status}`);
  if (size > MAX_VIDEO) throw new Sorry("This video is too long to dub.");
  const read = async (from: number, length: number) => {
    const part = await fetch(url, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal: AbortSignal.timeout(30000) });
    if (part.status !== 206 && !(part.status === 200 && from === 0 && length >= size)) throw new Error(`Range ${part.status}`);
    return new Uint8Array(await part.arrayBuffer());
  };
  let sound;
  try { sound = await soundOf(windowed(read, size), size, MAX_SECONDS); } catch (error) {
    if (error instanceof TooLong) throw new Sorry("This video is too long to dub.");
    console.error("[pixel-dub] Could not take the sound out", error);
    if (size > GROQ_LIMIT) throw new Sorry("This video can't be dubbed.");
    // A format we don't know: small enough to send as it is.
    sound = { bytes: await read(0, size), type: head.headers.get("content-type") ?? "video/mp4", name: `video.${url.split(".").pop()}` };
  }
  if (!sound) return { lines: [], spoken: null };
  if (sound.bytes.length > GROQ_LIMIT) throw new Sorry("This video is too long to dub.");

  const form = new FormData();
  form.append("file", new Blob([sound.bytes as BlobPart], { type: sound.type }), sound.name);
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60000) });
  if (response.status === 429) throw new Sorry("Dubbing is busy right now. Try again in a few minutes.", 429);
  if (!response.ok) throw new Error(`Whisper ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const heard = await response.json();
  return { lines: heardLines(heard.segments), spoken: typeof heard.language === "string" ? heard.language.toLowerCase() : null };
}

async function translate(texts: string[], language: string): Promise<string[]> {
  const gemini = Deno.env.get("GEMINI_API_KEY"), groq = Deno.env.get("GROQ_API_KEY");
  const services = [
    gemini && { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: gemini, model: "gemini-flash-lite-latest", extra: {} },
    groq && { url: "https://api.groq.com/openai/v1/chat/completions", key: groq, model: "openai/gpt-oss-120b", extra: { reasoning_effort: "low", include_reasoning: false } },
  ].filter((service) => !!service);
  for (const { url, key, model, extra } of services) {
    try {
      const response = await fetch(url, {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(40000),
        body: JSON.stringify({ model, temperature: 0.2, response_format: { type: "json_object" }, ...extra,
          messages: [{ role: "system", content: prompt(language, texts.length) }, { role: "user", content: JSON.stringify(texts) }] }),
      });
      const answer = response.ok ? readAnswer((await response.json())?.choices?.[0]?.message?.content, texts.length) : null;
      if (answer) return answer;
      console.error(`[pixel-dub] ${model}: ${response.status}`);
    } catch (error) { console.error(`[pixel-dub] ${model}`, error); }
  }
  throw new Sorry("Dubbing is busy right now. Try again in a few minutes.", 429);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await request.json().catch(() => null);
    const lang = body?.lang, language = languageName(lang);
    const table = body?.kind === "post" ? "posts" : body?.kind === "reel" ? "reels" : null;
    const id = String(body?.id ?? "");
    if (!language || !table || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Which video, and which language?" }, 400);

    const authorization = request.headers.get("Authorization") ?? "";
    const viewer = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { db: { schema: SCHEMA }, global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: who } = await viewer.auth.getUser(authorization.replace(/^Bearer /, ""));
    if (!who?.user) return json({ error: "Sign in to dub videos." }, 401);
    const { data: video, error: videoError } = await viewer.from(table).select("video_url").eq("id", id).maybeSingle();
    if (videoError) throw videoError;
    if (!video?.video_url) return json({ error: "That video isn't available." }, 404);
    if (!MEDIA.test(video.video_url)) return json({ error: "This video can't be dubbed." }, 422);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: SCHEMA }, auth: { persistSession: false } });
    const { data: kept, error: keptError } = await admin.from("video_dubs").select("lang, lines, spoken").eq("video_id", id).in("lang", ["", lang]);
    if (keptError) throw keptError;
    const done = kept.find((row) => row.lang === lang);
    if (done) return json({ lines: done.lines, spoken: done.spoken, same: false });
    let said = kept.find((row) => row.lang === "") as { lines: Line[]; spoken: string | null } | undefined;
    if (said && (!said.lines.length || alreadyIn(said.spoken, lang))) return json({ lines: said.lines, spoken: said.spoken, same: said.lines.length > 0 });

    const { data: turn, error: turnError } = await admin.rpc("claim_dub", { _user: who.user.id });
    if (turnError) throw turnError;
    if (turn === "yours") return json({ error: "You've had 20 videos dubbed today. Ones dubbed before still work." }, 429);
    if (turn !== "ok") return json({ error: "PIXEL has dubbed all it can for today. Try again tomorrow." }, 429);

    const keep = async (row: { lang: string; lines: Line[]; spoken: string | null }) => {
      const { error } = await admin.from("video_dubs").upsert({ video_id: id, ...row }, { onConflict: "video_id,lang" });
      if (error) console.error("[pixel-dub] Could not keep the words", error);
    };
    if (!said) { said = await listen(video.video_url); await keep({ lang: "", ...said }); }
    if (!said.lines.length || alreadyIn(said.spoken, lang)) return json({ lines: said.lines, spoken: said.spoken, same: said.lines.length > 0 });

    const batches: Line[][] = [];
    for (let i = 0; i < said.lines.length; i += BATCH) batches.push(said.lines.slice(i, i + BATCH));
    const words = (await Promise.all(batches.map((batch) => translate(batch.map((line) => line.t), language)))).flat();
    const lines = said.lines.map((line, i) => ({ ...line, t: words[i] || line.t }));
    await keep({ lang, lines, spoken: said.spoken });
    return json({ lines, spoken: said.spoken, same: false });
  } catch (error) {
    if (error instanceof Sorry) return json({ error: error.message }, error.status);
    console.error("[pixel-dub]", error);
    return json({ error: "Couldn't dub this video. Try again." }, 502);
  }
});
