import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { BarChart3, Check, Crown, Link2, Palette } from "lucide-react";
import { toast } from "sonner";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimegramBadge } from "@/components/PrimegramBadge";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { appUrl } from "@/lib/app-url";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Plan = { tier: string; price_kes: number };
type Mine = { badge: string | null; premium_tier: string | null; premium_until: string | null; is_verified: boolean; is_official: boolean };
type Target = { user_id: string; username: string; is_self: boolean };

const WEB_HOME = "https://omerijavan-sys.github.io/PIXEL";
const ORDER = ["standard", "pro", "max", "ultra"];
const TICKS: Record<string, string> = { standard: "#0866FF", pro: "#8A8D91", max: "#E8A800", ultra: "#111111" };
const TAGLINE: Record<string, string> = {
  standard: "Get verified and stand out",
  pro: "For creators who post every week",
  max: "For businesses and big creators",
  ultra: "Every feature, no limits",
};
/** What each tier includes on Primegram X itself. */
const PRIMEGRAM_PERKS: Record<string, string[]> = {
  standard: ["Blue tick on your profile, posts, reels and in search", "Premium like: your likes glow in your tick colour", "Chat wallpapers and extra premium reactions", "Classic app icons"],
  pro: ["Grey tick", "Schedule posts up to 30 days ahead", "Links in your stories", "3 free Starter boosts every month", "Everything in Standard"],
  max: ["Gold tick", "Impersonation protection", "Priority support from the Primegram team", "A song on your profile and a Contact button", "Everything in Pro"],
  ultra: ["Founder Black tick and the animated Founder ring", "Featured at the top of search on Primegram X", "Unlimited free boosts of every kind", "Every Primegram feature, and new ones first", "Everything in Max"],
};
/** What each tier unlocks in PIXEL. */
const PIXEL_PERKS: Record<string, string[]> = {
  standard: ["Your tick on every post, reel and profile in PIXEL", "Accent colour ring around your profile photo"],
  pro: ["Insights: followers, likes, comments and reel views", "HD uploads: 1080p video at a higher bitrate", "Everything in Standard"],
  max: ["Everything in Pro"],
  ultra: ["Everything in Max"],
};

const Premium = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [mine, setMine] = useState<Mine | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [p, m, t] = await Promise.all([
      supabase.rpc("primegram_plans" as never),
      supabase.rpc("my_primegram" as never),
      supabase.rpc("primegram_targets" as never),
    ]);
    setPlans(((p.data as unknown as Plan[]) ?? []).filter((x) => ORDER.includes(x.tier)).sort((a, b) => ORDER.indexOf(a.tier) - ORDER.indexOf(b.tier)));
    setMine(((m.data as unknown as Mine[]) ?? [])[0] ?? null);
    const list = (t.data as unknown as Target[]) ?? [];
    setTargets(list);
    setTarget((current) => current || list[0]?.user_id || "");
    return ((m.data as unknown as Mine[]) ?? [])[0] ?? null;
  }, []);

  useEffect(() => { if (user) void refresh(); }, [user?.id, refresh]);

  // Back from checkout: the payment webhook takes a few seconds to grant the plan.
  useEffect(() => {
    if (!user || !(params.get("paid") || params.get("reference") || params.get("trxref"))) return;
    toast.loading("Confirming your payment…", { id: "paid" });
    let tries = 0;
    const timer = setInterval(async () => {
      tries += 1;
      const m = await refresh();
      if ((m?.premium_until && new Date(m.premium_until).getTime() > Date.now()) || tries >= 12) {
        clearInterval(timer);
        toast.dismiss("paid");
        if (tries < 12) toast.success("Premium is active");
        else toast.info("Still confirming. It will appear here shortly.");
      }
    }, 4000);
    return () => { clearInterval(timer); toast.dismiss("paid"); };
  }, [user?.id, params, refresh]);

  const active = !!mine?.premium_until && new Date(mine.premium_until).getTime() > Date.now();

  const subscribe = async (tier: string, method: "mpesa" | "card") => {
    if (!target) return;
    setBusy(`${tier}:${method}`);
    try {
      const callback = Capacitor.isNativePlatform() ? `${WEB_HOME}/premium?paid=1` : appUrl("/premium?paid=1");
      const { data, error } = await supabase.functions.invoke("initialize-paystack-payment", {
        body: { payment_type: "premium", tier, method, for_ids: [target], callback_url: callback },
      });
      const message = (data as { error?: string } | null)?.error;
      if (error || message || !(data as { authorization_url?: string })?.authorization_url) throw new Error(message || "Couldn't start checkout. Please try again.");
      const url = (data as { authorization_url: string }).authorization_url;
      if (Capacitor.isNativePlatform()) await Browser.open({ url });
      else window.location.href = url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start checkout");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Crown className="h-6 w-6" /> PIXEL Premium</h1>
        <p className="text-sm text-muted-foreground">Premium is Primegram Premium: one plan, the same badge and perks on Primegram X and in PIXEL.</p>

        <Card className="space-y-1 p-4">
          <div className="flex items-center gap-2 font-semibold">Your status <PrimegramBadge userId={user?.id} className="h-5 w-5" /></div>
          <p className="text-sm text-muted-foreground">
            {active ? `${mine?.premium_tier} plan · active until ${new Date(mine!.premium_until!).toLocaleDateString()}` : mine?.is_verified || mine?.badge ? "Verified on Primegram X" : "No plan yet"}
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => navigate("/accounts")}><Link2 className="mr-1 h-4 w-4" /> Accounts Center</Button>
            <Button size="sm" variant="outline" onClick={() => navigate("/insights")}><BarChart3 className="mr-1 h-4 w-4" /> Insights</Button>
            <Button size="sm" variant="outline" onClick={() => navigate("/accounts#style")}><Palette className="mr-1 h-4 w-4" /> Profile style</Button>
          </div>
        </Card>

        {targets.length === 0 ? (
          <Card className="space-y-2 p-4">
            <p className="font-semibold">Link a Primegram account to subscribe</p>
            <p className="text-sm text-muted-foreground">Plans live on your Primegram X account. Link it once, and your badge and perks show up here.</p>
            <Button onClick={() => navigate("/accounts")}>Link Primegram account</Button>
          </Card>
        ) : targets.length > 1 || !targets[0].is_self ? (
          <Card className="space-y-2 p-4">
            <label className="text-sm font-semibold" htmlFor="target">Subscribe for</label>
            <select id="target" value={target} onChange={(e) => setTarget(e.target.value)} className="w-full rounded-md border bg-background p-2 text-sm">
              {targets.map((t) => <option key={t.user_id} value={t.user_id}>{t.is_self ? "This account" : "Linked"} · @{t.username}</option>)}
            </select>
          </Card>
        ) : null}

        {plans.map((plan) => {
          const current = active && mine?.premium_tier === plan.tier;
          return (
            <Card key={plan.tier} className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-lg font-bold capitalize">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true"><circle cx="12" cy="12" r="10" fill={TICKS[plan.tier]} /><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    {plan.tier}
                  </p>
                  <p className="text-sm text-muted-foreground">{TAGLINE[plan.tier]}</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold">KES {Number(plan.price_kes).toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">per month</p>
                </div>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">In PIXEL</p>
                <ul className="space-y-1 text-sm">{PIXEL_PERKS[plan.tier].map((p) => <li key={p} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{p}</li>)}</ul>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">On Primegram X</p>
                <ul className="space-y-1 text-sm">{PRIMEGRAM_PERKS[plan.tier].map((p) => <li key={p} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />{p}</li>)}</ul>
              </div>
              {current ? (
                <p className="text-sm font-medium">Your current plan</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button disabled={!target || !!busy} onClick={() => subscribe(plan.tier, "mpesa")}>{busy === `${plan.tier}:mpesa` ? "Opening…" : "Pay with M-Pesa"}</Button>
                  <Button variant="outline" disabled={!target || !!busy} onClick={() => subscribe(plan.tier, "card")}>{busy === `${plan.tier}:card` ? "Opening…" : "Pay by card"}</Button>
                </div>
              )}
            </Card>
          );
        })}
        <p className="text-center text-xs text-muted-foreground">M-Pesa buys one month. Card renews monthly on your own account. Payments are handled by Primegram X.</p>
      </main>
      <BottomNav />
    </div>
  );
};

export default Premium;
