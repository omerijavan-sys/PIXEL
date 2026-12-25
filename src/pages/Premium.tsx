import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Check, Gem, Loader2, Sparkles, Trash2, Video } from "lucide-react";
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
import { BLUE_VIDEO_SECONDS, COLOURS, daysLeft, EFFECTS, planLevel, planName, PLANS, type Effect, type PaidExtra, type PlanId } from "@/lib/plans";
import { mediaStorage } from "@/lib/media-storage";
import { compressVideo } from "@/lib/compress-video";
import { dateLocale, tr, trRich } from "@/lib/i18n";

type Mine = { plan: PlanId; expires_at: string };
type Me = { username: string; avatar_url: string | null; accent_color: string | null; profile_effect: Effect | null; pixel_verified: boolean; cover_video_url: string | null };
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
  const [extras, setExtras] = useState<PaidExtra[]>([]);
  const [blueUntil, setBlueUntil] = useState<string | null>(null);
  const [tokens, setTokens] = useState<number | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const checking = useRef(false);
  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    const [plans, membership, profile, requests, extraRows, blue, shop] = await Promise.all([
      db.from("plans").select("plan, price_kes"),
      db.from("memberships").select("plan, expires_at").eq("user_id", userId).maybeSingle(),
      db.from("profiles").select("username, avatar_url, accent_color, profile_effect, pixel_verified, cover_video_url").eq("id", userId).maybeSingle(),
      db.from("pixel_verification_requests").select("status, review_note").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("paid_extras").select("id, kind, tokens, days, price_kes").order("sort"),
      db.from("blue_verified").select("expires_at").eq("user_id", userId).maybeSingle(),
      db.rpc("my_shop"),
    ]);
    const error = plans.error ?? membership.error ?? profile.error ?? requests.error ?? extraRows.error ?? blue.error;
    if (error) { console.error("[plans] Could not load", error); setPrices(null); return; }
    setPrices(Object.fromEntries(plans.data!.map((row) => [row.plan, row.price_kes])));
    setMine(membership.data && daysLeft(membership.data.expires_at) > 0 ? membership.data : null);
    setMe(profile.data);
    setRequest(requests.data);
    setExtras((extraRows.data ?? []) as PaidExtra[]);
    setBlueUntil(blue.data && daysLeft(blue.data.expires_at) > 0 ? blue.data.expires_at : null);
    setTokens(shop.error ? null : ((shop.data as { tokens?: number } | null)?.tokens ?? null));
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
      toast.success(tr("Payment received. Thank you for supporting PIXEL."), { id: "paid" });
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
        toast.success(tr("Payment received. Thank you for supporting PIXEL."), { id: "paid" });
      } else if (tries >= 10) {
        toast.info(tr("We haven't seen the payment yet. If you paid, it counts as soon as it arrives."), { id: "paid" });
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

  /** A plan by its id, or an extra (Aura Tokens, Blue Verified) as "extra:<id>". */
  const pay = async (item: PlanId | `extra:${string}`, method: "mpesa" | "card") => {
    setBusy(`${item}:${method}`);
    try {
      const what = item.startsWith("extra:") ? { extra: item.slice(6) } : { plan: item };
      const { data, error } = await db.functions.invoke("pixel-membership", { body: { action: "start", ...what, method, email: email.trim(), return_url: shareUrl("/premium") } });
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

  /** The looping profile video that comes with Blue Verified: the first 10 seconds play, over and over. */
  const setVideo = async (file: File | null) => {
    if (!userId || !me) return;
    setBusy("video");
    try {
      let url: string | null = null;
      if (file) {
        if (!file.type.startsWith("video/")) throw new Error(tr("Choose a video."));
        if (file.size > 100 * 1024 * 1024) throw new Error(tr("Choose a video under 100 MB."));
        const small = await compressVideo(file);
        const path = `${userId}/cover-video-${crypto.randomUUID()}.${small.ext}`;
        const { error } = await mediaStorage.from("avatars").upload(path, small.file, { contentType: small.contentType });
        if (error) throw error;
        url = mediaStorage.from("avatars").getPublicUrl(path).data.publicUrl;
      }
      const { error } = await db.from("profiles").update({ cover_video_url: url }).eq("id", userId);
      if (error) throw error;
      const old = me.cover_video_url;
      setMe({ ...me, cover_video_url: url });
      refreshBadge(userId);
      // The old video isn't used any more.
      const oldPath = old?.split("/m/avatars/")[1];
      if (oldPath) void mediaStorage.from("avatars").remove([decodeURIComponent(oldPath)]);
      toast.success(url ? tr("Your profile video is on") : tr("Profile video removed"));
    } catch (error) {
      console.error("[plans] Could not set the profile video", error);
      toast.error(errMessage(error, tr("Couldn't save your profile video. Try again.")));
    } finally { setBusy(""); }
  };

  const planned = planLevel(mine?.plan);
  // Blue Verified comes with everything the plans have.
  const level = blueUntil ? PLANS.length : planned;
  const blue = extras.find((extra) => extra.kind === "blue_verified");
  const tokenPacks = extras.filter((extra) => extra.kind === "tokens");
  const payButtons = (item: `extra:${string}`, name: string) => (
    <div className="grid grid-cols-2 gap-2">
      <Button aria-label={tr("Pay for {name} with M-Pesa", { name })} disabled={!!busy} onClick={() => void pay(item, "mpesa")}>{busy === `${item}:mpesa` ? tr("Opening…") : "M-Pesa"}</Button>
      <Button aria-label={tr("Pay for {name} by card", { name })} variant="outline" disabled={!!busy} onClick={() => void pay(item, "card")}>{busy === `${item}:card` ? tr("Opening…") : tr("Card")}</Button>
    </div>
  );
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
              {mine ? <BadgeIcon kind={mine.plan} className="h-9 w-9 shrink-0" /> : blueUntil ? <BadgeIcon kind="verified" className="h-9 w-9 shrink-0" /> : <Sparkles className="h-8 w-8 shrink-0 text-muted-foreground" />}
              <div>
                <p className="flex items-center gap-1 font-semibold">{mine ? tr("You're on {planName}", { planName: planName(mine.plan) }) : blueUntil ? tr("You have Blue Verified") : tr("You don't have a plan yet")}</p>
                <p className="text-sm text-muted-foreground">{mine ? tr("Until {value}. It doesn't renew by itself.", { value: new Date(mine.expires_at).toLocaleDateString(dateLocale) }) : blueUntil ? tr("Everything in Spark, Nova and Eclipse") : tr("PIXEL is free. A plan adds some shine.")}</p>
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
                    <p className="shrink-0 text-end"><b className="text-lg">{tr("KES {prices}", { prices: prices[plan.id]?.toLocaleString() })}</b><span className="block text-xs text-muted-foreground">{tr("for 30 days")}</span></p>
                  </div>
                  <ul className="space-y-1.5 text-sm">{plan.perks.map((perk) => <li key={perk} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{perk}</li>)}</ul>
                  {blueUntil && !current ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground"><BadgeIcon kind="verified" className="h-4 w-4 shrink-0" />{tr("You have all of this with Blue Verified.")}</p>
                  ) : plan.level < planned ? (
                    <p className="text-sm text-muted-foreground">{tr("Included in {planName}. You can switch to it when {planName2} ends.", { planName: planName(mine?.plan), planName2: planName(mine?.plan) })}</p>
                  ) : (
                    <div className="space-y-2">
                      {current && <p className="text-sm text-muted-foreground">{tr("Paying again adds 30 days.")}</p>}
                      {mine && plan.level > planned && <p className="text-sm text-muted-foreground">{tr("The value of your remaining {planName} days is added as {name} days.", { planName: planName(mine.plan), name: plan.name })}</p>}
                      <div className="grid grid-cols-2 gap-2">
                        <Button aria-label={tr("Pay for {name} with M-Pesa", { name: plan.name })} disabled={!!busy} onClick={() => void pay(plan.id, "mpesa")}>{busy === `${plan.id}:mpesa` ? tr("Opening…") : "M-Pesa"}</Button>
                        <Button aria-label={tr("Pay for {name} by card", { name: plan.name })} variant="outline" disabled={!!busy} onClick={() => void pay(plan.id, "card")}>{busy === `${plan.id}:card` ? tr("Opening…") : tr("Card")}</Button>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
            {blue && (
              <Card id="blue" className={`space-y-4 p-4 ${blueUntil ? "border-sky-400" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <BadgeIcon kind="verified" className="h-10 w-10 shrink-0" />
                    <div><h2 className="text-lg font-bold">{tr("Blue Verified")}</h2><p className="text-sm text-muted-foreground">{tr("Everything PIXEL has, with the blue badge")}</p></div>
                  </div>
                  <p className="shrink-0 text-end"><b className="text-lg">{tr("KES {prices}", { prices: blue.price_kes.toLocaleString() })}</b><span className="block text-xs text-muted-foreground">{tr("for {days} days", { days: blue.days ?? 30 })}</span></p>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {[tr("Everything in Spark, Nova and Eclipse"), tr("The blue Verified badge next to your name"), tr("A {seconds}-second video that loops behind your profile", { seconds: BLUE_VIDEO_SECONDS }), tr("It doesn't renew by itself")].map((perk) => <li key={perk} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{perk}</li>)}
                </ul>
                {blueUntil && <p className="text-sm">{tr("You have Blue Verified until {value}. Paying again adds {days} days.", { value: new Date(blueUntil).toLocaleDateString(dateLocale), days: blue.days ?? 30 })}</p>}
                {payButtons(`extra:${blue.id}`, tr("Blue Verified"))}
                {blueUntil && me && (
                  <div className="space-y-2 border-t pt-3">
                    <h3 className="flex items-center gap-2 font-semibold"><Video className="h-4 w-4" />{tr("Profile video")}</h3>
                    <p className="text-sm text-muted-foreground">{tr("The first {seconds} seconds play on a loop, without sound, behind your profile.", { seconds: BLUE_VIDEO_SECONDS })}</p>
                    {me.cover_video_url && <video src={me.cover_video_url} muted autoPlay playsInline loop className="aspect-video w-full rounded-lg bg-black object-cover"
                      onTimeUpdate={(event) => { if (event.currentTarget.currentTime >= BLUE_VIDEO_SECONDS) event.currentTarget.currentTime = 0; }} />}
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="secondary" disabled={busy === "video"}>
                        <label className="cursor-pointer">{busy === "video" ? tr("Uploading…") : me.cover_video_url ? tr("Change video") : tr("Choose a video")}
                          <input type="file" accept="video/*" className="hidden" disabled={busy === "video"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void setVideo(file); }} />
                        </label>
                      </Button>
                      {me.cover_video_url && <Button size="sm" variant="ghost" disabled={busy === "video"} onClick={() => void setVideo(null)}><Trash2 className="me-1 h-4 w-4" />{tr("Remove video")}</Button>}
                    </div>
                  </div>
                )}
              </Card>
            )}

            {tokenPacks.length > 0 && (
              <Card id="tokens" className="space-y-4 p-4">
                <div className="flex items-center gap-3">
                  <Gem className="h-9 w-9 shrink-0 text-cyan-300" />
                  <div><h2 className="text-lg font-bold">{tr("Aura Tokens")}</h2><p className="text-sm text-muted-foreground">{trRich("Spend them in the <shop>Aura shop</shop> on titles, name colours and skies.", { shop: (t) => <Link to="/aura/shop" className="underline">{t}</Link> })}</p></div>
                </div>
                {tokens !== null && <p className="text-sm">{tr("You have {tokens} tokens.", { tokens: tokens.toLocaleString() })}</p>}
                {tokenPacks.map((pack) => {
                  const name = tr("{tokens} Aura Tokens", { tokens: pack.tokens ?? 0 });
                  return (
                    <div key={pack.id} className="space-y-2 rounded-lg border p-3">
                      <p className="flex items-center justify-between gap-2"><b className="flex items-center gap-1.5"><Gem className="h-4 w-4 text-cyan-300" />{name}</b><b>{tr("KES {prices}", { prices: pack.price_kes.toLocaleString() })}</b></p>
                      {payButtons(`extra:${pack.id}`, name)}
                    </div>
                  );
                })}
              </Card>
            )}

            <p className="text-center text-xs text-muted-foreground">{trRich("Paystack handles the payment. By paying you agree to the <terms>Terms</terms>.", { terms: (t) => <Link to="/terms" className="underline">{t}</Link> })}</p>

            {me && (
              <Card id="style" className="space-y-4 p-4">
                <h2 className="font-semibold">{tr("Your style")}</h2>
                <div className="flex items-center gap-5 py-2 ps-2">
                  <ProfileRing accent={level >= 1 ? me.accent_color : null} effect={level >= (EFFECTS.find((e) => e.id === me.profile_effect)?.level ?? 9) ? me.profile_effect : null}>
                    <Avatar className="h-20 w-20"><AvatarImage src={me.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{me.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  </ProfileRing>
                  <p className="flex items-center gap-1 font-semibold">&lrm;@{me.username}<PixelBadge userId={userId} className="h-5 w-5" /></p>
                </div>
                {level < 1 ? <p className="text-sm text-muted-foreground">{tr("Colours and effects come with a plan or Blue Verified.")}</p> : (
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
              <div className="flex items-center gap-3"><BadgeIcon kind="verified" className="h-9 w-9 shrink-0" /><div><h2 className="font-semibold">{tr("Verified by the PIXEL team")}</h2><p className="text-sm text-muted-foreground">{tr("Free. The PIXEL team checks that you are who you say, and the badge stays.")}</p></div></div>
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
