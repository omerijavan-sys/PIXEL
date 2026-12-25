// Payments for PIXEL's own plans, through the same Paystack account as Primegram X.
//
// Callers:
// - A signed-in member sends { action: "start", plan, method, return_url } (or extra in place of plan, for Aura Tokens
//   or Blue Verified, from paid_extras) and gets Paystack's checkout address,
//   or { action: "check" } to have their unfinished payments looked up.
// - Paystack, by way of Primegram X's paystack-webhook: the account has one webhook address, and it passes on
//   every payment whose reference starts with px_, unchanged and with Paystack's signature.
//
// Nobody's word is taken for a payment: Paystack is always asked, and complete_membership_payment counts it once.
// Deployed with verify_jwt off, because Paystack has no PIXEL login; members are checked here.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { paidAmount, REFERENCE, returnUrl, signedByPaystack } from "./payment.ts";

const HOME = "https://omerijavan-sys.github.io/PIXEL/premium";
const SCHEMA = "pixel";
const PLAN_NAMES: Record<string, string> = { spark: "Spark", nova: "Nova", eclipse: "Eclipse" };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const service = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: SCHEMA }, auth: { persistSession: false } });

async function paystack(secret: string, path: string, body?: unknown) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.status) throw new Error(`Paystack ${response.status}: ${result?.message ?? "no answer"}`);
  return result.data;
}

/** What the receipt calls an extra, from its row in paid_extras. */
async function extraName(id: string) {
  const { data } = await service().from("paid_extras").select("kind, tokens, days").eq("id", id).maybeSingle();
  if (data?.kind === "tokens") return `PIXEL ${data.tokens} Aura Tokens`;
  if (data?.kind === "blue_verified") return `PIXEL Blue Verified, ${data.days} days`;
  return "PIXEL";
}

/** Asks Paystack about a payment and turns it into a plan. False while it isn't paid. */
async function settle(secret: string, reference: string) {
  const data = await paystack(secret, `/transaction/verify/${reference}`);
  const amount = paidAmount(reference, data);
  if (amount === null) return false;
  const { data: outcome, error } = await service().rpc("complete_membership_payment", { _reference: reference, _amount_kes: amount, _channel: data.channel ?? null });
  if (error) throw error;
  if (outcome !== "done") console.error("[pixel-membership] Paid but not counted", reference, outcome);
  return outcome === "done";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Not found" }, 404);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return json({ error: "Payments aren't available right now." }, 503);
  const raw = await req.text();

  const signature = req.headers.get("x-paystack-signature");
  if (signature) {
    if (!(await signedByPaystack(secret, raw, signature))) return json({ error: "Invalid signature" }, 401);
    try {
      const event = JSON.parse(raw);
      const reference = String(event?.data?.reference ?? "");
      if (event?.event === "charge.success" && REFERENCE.test(reference)) await settle(secret, reference);
      return json({ received: true });
    } catch (error) {
      console.error("[pixel-membership] Webhook failed", error);
      return json({ error: "Try again" }, 502); // Paystack sends it again later
    }
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const member = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    db: { schema: SCHEMA }, global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
  });
  const { data: { user } } = await member.auth.getUser(authorization.replace(/^Bearer /, ""));
  if (!user) return json({ error: "Sign in first." }, 401);

  let body: { action?: unknown; plan?: unknown; extra?: unknown; method?: unknown; email?: unknown; return_url?: unknown };
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid request" }, 400); }

  try {
    if (body?.action === "check") {
      const since = new Date(Date.now() - 3 * 86400000).toISOString();
      const { data: waiting, error } = await member.from("membership_payments").select("reference").is("paid_at", null).gt("created_at", since)
        .order("created_at", { ascending: false }).limit(5);
      if (error) throw error;
      const results = await Promise.allSettled((waiting ?? []).map((payment) => settle(secret, payment.reference)));
      return json({ paid: results.some((result) => result.status === "fulfilled" && result.value) });
    }
    if (body?.action !== "start") return json({ error: "Invalid request" }, 400);

    const email = String(user.email || body.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ error: "Enter an email address for your receipt." }, 400);
    const extra = typeof body.extra === "string" ? body.extra : null;
    const { data: started, error } = extra
      ? await member.rpc("start_extra_payment", { _extra: extra })
      : await member.rpc("start_membership_payment", { _plan: String(body.plan ?? "") });
    // P0001 is a message written for the member, such as "You can choose this plan when your current one ends".
    if (error) return json({ error: error.code === "P0001" ? error.message : "Couldn't start the payment. Try again." }, 400);
    const { reference, amount_kes } = started[0];
    const checkout = await paystack(secret, "/transaction/initialize", {
      email, amount: amount_kes * 100, currency: "KES", reference,
      channels: body.method === "card" ? ["card"] : ["mobile_money"],
      callback_url: returnUrl(body.return_url, HOME),
      metadata: { app: "pixel", item: extra ? await extraName(extra) : `PIXEL ${PLAN_NAMES[String(body.plan)] ?? "plan"}, 30 days` },
    });
    return json({ url: checkout.authorization_url });
  } catch (error) {
    console.error("[pixel-membership]", error);
    return json({ error: "Couldn't reach the payment service. Try again." }, 502);
  }
});
