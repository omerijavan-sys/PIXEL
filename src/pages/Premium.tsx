import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { BadgeIcon, PixelBadge } from "@/components/PixelBadge";
import { ProfileRing } from "@/components/ProfileRing";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { refreshBadge } from "@/hooks/usePixelBadge";
import { shareUrl } from "@/lib/app-url";
import { db, errMessage } from "@/lib/db";
import { COLOURS, daysLeft, EFFECTS, planLevel, planName, PLANS, type Effect, type PlanId } from "@/lib/plans";
import { dateLocale, tr, trRich } from "@/lib/i18n";

type Mine = { plan: PlanId; expires_at: string };
type Me = { username: string; avatar_url: string | null; accent_color: string | null; profile_effect: Effect | null; pixel_verified: boolean };
type Request = { status: "pending" | "approved" | "denied"; review_note: string };

const CATEGORIES = [["creator", tr("Creator")], ["public_figure", tr("Public figure")], ["business", tr("Business or organisation")]];

const Premium = () => {
  const { user } = useAuth();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const [prices, setPrices] = useState<Record<string, number> | null>();
  const [mine, setMine] = useState<Mine | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const checking = useRef(false);
  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    const [plans, membership, profile, requests] = await Promise.all([
      db.from("plans").select("plan, price_kes"),
      db.from("memberships").select("plan, expires_at").eq("user_id", userId).maybeSingle(),
      db.from("profiles").select("username, avatar_url, accent_color, profile_effect, pixel_verified").eq("id", userId).maybeSingle(),
      db.from("pixel_verification_requests").select("status, review_note").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const error = plans.error ?? membership.error ?? profile.error ?? requests.error;
    if (error) { console.error("[plans] Could not load", error); setPrices(null); return; }
    setPrices(Object.fromEntries(plans.data!.map((row) => [row.plan, row.price_kes])));
    setMine(membership.data && daysLeft(membership.data.expires_at) > 0 ? membership.data : null);
    setMe(profile.data);
    setRequest(requests.data);
  }, [userId]);

  /** Looks up unfinished payments. Resolves to whether one was just counted. */
  const confirmPayments = useCallback(async () => {
    if (!userId || checking.current) return false;
    checking.current = true;
    try {
      const since = new Date(Date.now() - 3 * 86400000).toISOString();
      const { count } = await db.from("membership_payments").select("reference", { count: "exact", head: true }).eq("user_id", userId).is("paid_at", null).gt("created_at", since);
      if (!count) return false;
      const { data } = await db.functions.invoke("pixel-membership", { body: { action: "check" } });
      if (!data?.paid) return false;
      refreshBadge(userId);
      await load();
      toast.success(tr("Payment received. Your plan is active."), { id: "paid" });
      return true;
    } finally { checking.current = false; }
  }, [load, userId]);

  useEffect(() => { void load(); }, [load]);
  // Someone who paid in another tab, or closed Paystack's page early, is caught when they look here again.
  useEffect(() => {
    void confirmPayments();
    const look = () => { if (document.visibilityState === "visible") { void load(); void confirmPayments(); } };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [confirmPayments, load]);

  // Back from Paystack. M-Pesa can take a moment, and Paystack may have told the server already.
  const returned = params.get("reference") ?? params.get("trxref");
  useEffect(() => {
    if (!returned || !userId) return;
    let tries = 0;
    let timer = 0;
    let stopped = false;
    toast.loading(tr("Confirming your payment…"), { id: "paid" });
    const look = async () => {
      tries += 1;
      const { data } = await db.from("membership_payments").select("paid_at").eq("reference", returned).maybeSingle();
      if (stopped) return;
      if (data?.paid_at) {
        refreshBadge(userId);
        await load();
        toast.success(tr("Payment received. Your plan is active."), { id: "paid" });
      } else if (tries >= 10) {
        toast.info(tr("We haven't seen the payment yet. If you paid, your plan starts as soon as it arrives."), { id: "paid" });
      } else {
        const confirmed = await confirmPayments();
        if (stopped) return;
        if (!confirmed) { timer = window.setTimeout(() => void look(), 3000); return; }
      }
      setParams({}, { replace: true });
    };
    void look();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [returned, userId, load, confirmPayments, setParams]);

  useEffect(() => { if (hash && prices) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash, prices]);

  const pay = async (plan: PlanId, method: "mpesa" | "card") => {
    setBusy(`${plan}:${method}`);
    try {
      const { data, error } = await db.functions.invoke("pixel-membership", { body: { action: "start", plan, method, email: email.trim(), return_url: shareUrl("/premium") } });
      if (error || !data?.url) {
        const answer = await (error?.context as Response | undefined)?.json?.().catch(() => null);
        throw new Error(answer?.error ?? tr("Couldn't start the payment. Try again."));
      }
      if (Capacitor.isNativePlatform()) await Browser.open({ url: data.url });
      else window.location.href = data.url;
    } catch (error) {
      toast.error(errMessage(error));
    } finally { setBusy(""); }
  };

  const saveStyle = async (style: Partial<Pick<Me, "accent_color" | "profile_effect">>) => {
    if (!userId || !me) return;
    const { error } = await db.from("profiles").update(style).eq("id", userId);
    if (error) return toast.error(errMessage(error, tr("Couldn't change your style")));
    setMe({ ...me, ...style });
    refreshBadge(userId);
  };

  const askVerified = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy("verify");
    const { error } = await db.from("pixel_verification_requests").insert({ user_id: userId, category: form.get("category"), reason: String(form.get("reason")).trim() });
    setBusy("");
    if (error) { console.error("[plans] Could not send the request", error); return toast.error(tr("Couldn't send your request. Try again.")); }
    toast.success(tr("Request sent"));
    await load();
  };

  const level = planLevel(mine?.plan);
  const needsEmail = !!user && !user.email;

  return (
    <div className="relative z-10 min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><Sparkles className="h-6 w-6 text-primary" /> {tr("Plans and badges")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{tr("Made for PIXEL, and only for PIXEL. Primegram Premium is separate.")}</p>
        </div>
        {prices === undefined ? (
          <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label={tr("Loading")} /></div>
        ) : prices === null ? (
          <Card className="space-y-3 p-8 text-center"><p>{tr("Couldn't load the plans.")}</p><Button variant="secondary" onClick={() => { setPrices(undefined); void load(); }}>{tr("Try again")}</Button></Card>
        ) : (
          <>
            <Card className="flex items-center gap-3 p-4">
              {mine ? <BadgeIcon kind={mine.plan} className="h-9 w-9 shrink-0" /> : <Sparkles className="h-8 w-8 shrink-0 text-muted-foreground" />}
              <div>
                <p className="flex items-center gap-1 font-semibold">{mine ? tr("You're on {planName}", { planName: planName(mine.plan) }) : tr("You don't have a plan yet")}</p>
                <p className="text-sm text-muted-foreground">{mine ? tr("Until {value}. It doesn't renew by itself.", { value: new Date(mine.expires_at).toLocaleDateString(dateLocale) }) : tr("PIXEL is free. A plan adds some shine.")}</p>
              </div>
            </Card>

            {needsEmail && (
              <Card className="space-y-1 p-4"><Label htmlFor="receipt">{tr("Email for your receipt")}</Label><Input id="receipt" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Card>
            )}

            {PLANS.map((plan) => {
              const current = mine?.plan === plan.id;
              return (
                <Card key={plan.id} className={`space-y-4 p-4 ${current ? "border-primary" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <BadgeIcon kind={plan.id} className="h-10 w-10 shrink-0" />
                      <div><h2 className="text-lg font-bold">{plan.name}</h2><p className="text-sm text-muted-foreground">{plan.tagline}</p></div>
                    </div>
                    <p className="shrink-0 text-right"><b className="text-lg">{tr("KES {prices}", { prices: prices[plan.id]?.toLocaleString() })}</b><span className="block text-xs text-muted-foreground">{tr("for 30 days")}</span></p>
                  </div>
                  <ul className="space-y-1.5 text-sm">{plan.perks.map((perk) => <li key={perk} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{perk}</li>)}</ul>
                  {plan.level < level ? (
                    <p className="text-sm text-muted-foreground">{tr("Included in {planName}. You can switch to it when {planName2} ends.", { planName: planName(mine?.plan), planName2: planName(mine?.plan) })}</p>
                  ) : (
                    <div className="space-y-2">
                      {current && <p className="text-sm text-muted-foreground">{tr("Paying again adds 30 days.")}</p>}
                      {mine && plan.level > level && <p className="text-sm text-muted-foreground">{tr("The value of your remaining {planName} days is added as {name} days.", { planName: planName(mine.plan), name: plan.name })}</p>}
                      <div className="grid grid-cols-2 gap-2">
                        <Button aria-label={tr("Pay for {name} with M-Pesa", { name: plan.name })} disabled={!!busy} onClick={() => void pay(plan.id, "mpesa")}>{busy === `${plan.id}:mpesa` ? tr("Opening…") : "M-Pesa"}</Button>
                        <Button aria-label={tr("Pay for {name} by card", { name: plan.name })} variant="outline" disabled={!!busy} onClick={() => void pay(plan.id, "card")}>{busy === `${plan.id}:card` ? tr("Opening…") : tr("Card")}</Button>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
            <p className="text-center text-xs text-muted-foreground">{trRich("Paystack handles the payment. By paying you agree to the <terms>Terms</terms>.", { terms: (t) => <Link to="/terms" className="underline">{t}</Link> })}</p>

            {me && (
              <Card id="style" className="space-y-4 p-4">
                <h2 className="font-semibold">{tr("Your style")}</h2>
                <div className="flex items-center gap-5 py-2 pl-2">
                  <ProfileRing accent={level >= 1 ? me.accent_color : null} effect={level >= (EFFECTS.find((e) => e.id === me.profile_effect)?.level ?? 9) ? me.profile_effect : null}>
                    <Avatar className="h-20 w-20"><AvatarImage src={me.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{me.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  </ProfileRing>
                  <p className="flex items-center gap-1 font-semibold">@{me.username}<PixelBadge userId={userId} className="h-5 w-5" /></p>
                </div>
                {level < 1 ? <p className="text-sm text-muted-foreground">{tr("Colours and effects come with a plan.")}</p> : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {COLOURS.map((colour) => (
                        <button key={colour} type="button" aria-label={tr("Colour {colour}", { colour })} aria-pressed={me.accent_color === colour} onClick={() => void saveStyle({ accent_color: colour })}
                          className={`h-9 w-9 rounded-full border-2 ${me.accent_color === colour ? "border-white" : "border-transparent"}`} style={{ background: colour }} />
                      ))}
                      {me.accent_color && <Button size="sm" variant="ghost" onClick={() => void saveStyle({ accent_color: null })}>{tr("No colour")}</Button>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant={me.profile_effect ? "secondary" : "default"} aria-pressed={!me.profile_effect} onClick={() => void saveStyle({ profile_effect: null })}>{tr("No effect")}</Button>
                      {EFFECTS.map((effect) => (
                        <Button key={effect.id} size="sm" disabled={effect.level > level} aria-pressed={me.profile_effect === effect.id}
                          variant={me.profile_effect === effect.id ? "default" : "secondary"} onClick={() => void saveStyle({ profile_effect: effect.id })}>
                          {effect.name}{effect.level > level && ` (${PLANS[effect.level - 1].name})`}
                        </Button>
                      ))}
                    </div>
                  </>
                )}
              </Card>
            )}

            <Card id="verified" className="space-y-3 p-4">
              <div className="flex items-center gap-3"><BadgeIcon kind="verified" className="h-9 w-9 shrink-0" /><div><h2 className="font-semibold">{tr("Verified")}</h2><p className="text-sm text-muted-foreground">{tr("Free, and can't be bought. The PIXEL team checks that you are who you say.")}</p></div></div>
              {me?.pixel_verified ? <p className="text-sm">{tr("You're verified.")}</p> : request?.status === "pending" ? <p className="text-sm">{tr("We have your request and will tell you the answer.")}</p> : (
                <form className="space-y-3" onSubmit={(event) => void askVerified(event)}>
                  {request?.status === "denied" && <p className="text-sm text-muted-foreground">{tr("Your last request wasn't approved. {review_note}", { review_note: request.review_note })}</p>}
                  <div className="space-y-1"><Label htmlFor="category">{tr("You are a")}</Label>
                    <select id="category" name="category" className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">{CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
                  <div className="space-y-1"><Label htmlFor="reason">{tr("Who are you, and where can we check it?")}</Label>
                    <Textarea id="reason" name="reason" required minLength={30} maxLength={1000} placeholder={tr("Your real name or business, and links such as a website or news article")} /></div>
                  <Button type="submit" variant="secondary" disabled={busy === "verify"}>{tr("Ask for Verified")}</Button>
                </form>
              )}
            </Card>
          </>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default Premium;
