import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { generateChatCompletion, GatewayError } from "npm:@lovable.dev/ai-gateway";
import { z } from "npm:zod@3";

const Body = z.object({
  caption: z.string().max(5000).optional().default(""),
  imageUrl: z.string().url().max(2000).optional(),
});

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: claims, error: claimsError } = await supabase.auth.getClaims(authHeader.slice(7));
  if (claimsError || !claims?.claims) return json({ error: "Unauthorized" }, 401);

  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  const { caption, imageUrl } = parsed.data;
  if (!caption.trim() && !imageUrl) return json({ safe: true, category: "none", reason: "" });

  const content: Array<Record<string, unknown>> = [
    { type: "text", text: `Review this social media post for safety. Caption: """${caption}"""` },
  ];
  if (imageUrl) content.push({ type: "image_url", image_url: { url: imageUrl } });

  try {
    const res = await generateChatCompletion({
      model: "google/gemini-3.8-flash",
      messages: [
        {
          role: "system",
          content:
            "You are a content moderator for Primegram, a photo sharing app. Flag only clearly harmful content: hate speech, harassment, sexual content, graphic violence, self-harm, illegal activity, or spam/scams. Normal everyday posts are safe. Reply in JSON.",
        },
        { role: "user", content },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "safety_result",
          strict: true,
          schema: {
            type: "object",
            properties: {
              safe: { type: "boolean" },
              category: {
                type: "string",
                enum: ["none", "hate", "harassment", "sexual", "violence", "self_harm", "illegal", "spam"],
              },
              reason: { type: "string", description: "One short, friendly sentence for the user. Empty if safe." },
            },
            required: ["safe", "category", "reason"],
            additionalProperties: false,
          },
        },
      },
    } as never);
    const text = (res as any)?.choices?.[0]?.message?.content ?? "";
    const result = JSON.parse(typeof text === "string" ? text : "{}");
    return json({ safe: Boolean(result.safe), category: String(result.category ?? "none"), reason: String(result.reason ?? "") });
  } catch (e) {
    if (e instanceof GatewayError) {
      const status = e.httpStatus === 402 || e.httpStatus === 429 || e.httpStatus === 403 ? e.httpStatus : 502;
      return json({ error: e.message }, status);
    }
    console.error("post-safety-check failed", e);
    return json({ error: "Safety check failed" }, 500);
  }
});
