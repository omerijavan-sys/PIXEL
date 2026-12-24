import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clapperboard, Gem, Loader2, ShoppingBag, Sparkles, Users } from "lucide-react";
import { toast } from "sonner";
import { Trophies } from "@/components/AuraCard";
import { AuraOrb } from "@/components/AuraOrb";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { PixelBadge } from "@/components/PixelBadge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { monthName, nextStage, stageOf, STAGES, type MyAura } from "@/lib/aura";
import { db, errMessage } from "@/lib/db";
import { daysLeft } from "@/lib/plans";

const EARN = [["Someone gives you Aura", 5], ["A new follower", 3], ["Someone comments on your post or reel", 2], ["Someone reacts to your post, reel or story", 1]] as const;

const Aura = () => {
  const { user } = useAuth();
  const [mine, setMine] = useState<MyAura | null>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc("my_aura");
    if (error) console.error("[aura] Could not load Aura", error);
    setMine(data ?? null);
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const join = async (joined: boolean) => {
    if (!joined && !window.confirm("Hide your Aura and leave the league? You still earn Aura and tokens, but stop counting for your crew. You can come back any time.")) return;
    setBusy(true);
    const { error } = await db.rpc("set_aura_joined", { _joined: joined });
    if (error) toast.error(errMessage(error, "That didn't work. Try again."));
    else { toast.success(joined ? "You're in. Glow on." : "Your Aura is hidden"); await load(); }
    setBusy(false);
  };

  const next = mine ? nextStage(mine.aura) : null;
  const days = mine ? daysLeft(mine.ends_at) : 0;

  return (
    <div className="relative z-10 min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        {mine === undefined ? (
          <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div>
        ) : mine === null ? (
          <Card className="space-y-3 p-8 text-center"><p>Couldn't load your Aura.</p><Button variant="secondary" onClick={() => { setMine(undefined); void load(); }}>Try again</Button></Card>
        ) : (
          <>
            <section className="overflow-hidden pb-4 pt-2 text-center">
              <h1 className="text-xl font-bold">{monthName(mine.month)} Aura Season</h1>
              <p className="text-sm text-muted-foreground">{days === 1 ? "Last day" : `${days} days left`}. Everyone starts from zero on the 1st.</p>
              <AuraOrb stage={mine.stage} className="mb-14 mt-16 h-36 w-36"><span className="text-4xl font-black text-white [text-shadow:0_2px_10px_rgb(0_0_0/0.7)]">{mine.aura}</span></AuraOrb>
              <p className="text-2xl font-bold">{stageOf(mine.stage).name}</p>
              <p className="text-sm text-muted-foreground">{mine.people === 0 ? "Aura comes from what you mean to others" : `From ${mine.people} ${mine.people === 1 ? "person" : "people"} this month`}</p>
              {next && (
                <div className="mx-auto mt-4 max-w-xs">
                  <div role="progressbar" aria-label={`Progress to ${next.stage.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(next.progress * 100)} className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full" style={{ width: `${next.progress * 100}%`, background: `linear-gradient(90deg, ${next.stage.colours[1]}, ${next.stage.colours[0]})` }} />
                  </div>
                  <p className="mt-1 text-sm">{next.needs} more to {next.stage.name}</p>
                </div>
              )}
            </section>

            {mine.barred ? <Card className="p-4 text-sm">You were taken out of Aura Seasons because your Aura looked unfair. Contact support if you think this is a mistake.</Card> : !mine.joined && (
              <Card className="space-y-3 border-primary p-4 text-center">
                <p className="font-semibold">Join the season</p>
                <p className="text-sm text-muted-foreground">You'll play in a league of up to 20 people, who see your name, photo and Aura. Your stage and trophies show on your profile. You can leave any time.</p>
                <Button disabled={busy} onClick={() => void join(true)}>Join</Button>
              </Card>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Card className="p-4"><Gem className="mb-1 h-5 w-5 text-cyan-300" /><p className="text-2xl font-bold">{mine.tokens.toLocaleString()}</p><p className="text-xs text-muted-foreground">Aura Tokens to spend in the shop. They never run out of time.</p></Card>
              <Card className="p-4"><Sparkles className="mb-1 h-5 w-5 text-amber-300" /><p className="text-2xl font-bold">{mine.gifts_left} of 3</p><p className="text-xs text-muted-foreground">{mine.can_give || mine.barred ? "Left to give today. Tap the sparkle on someone's post or profile." : "You can give Aura once your account is a week old."}</p></Card>
            </div>

            <nav aria-label="Aura" className="grid grid-cols-3 gap-3">
              {([["/aura/shop", ShoppingBag, "Shop"], ["/aura/crew", Users, "Crew"], [`/aura/recap/${mine.month}`, Clapperboard, "Recap"]] as const).map(([to, Icon, label]) => (
                <Link key={label} to={to} className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-white/5 py-3 text-sm font-medium hover:bg-white/10"><Icon className="h-5 w-5 text-primary" />{label}</Link>
              ))}
            </nav>

            {mine.joined && !mine.barred && (
              <Card className="p-4">
                <h2 className="font-semibold">Your league</h2>
                <p className="mb-2 text-xs text-muted-foreground">The top 3 get 50, 30 and 20 extra tokens, if they reach Glow and the league has at least 5 people.</p>
                <ol>
                  {mine.league.map((person) => (
                    <li key={person.id}>
                      <Link to={`/profile/${person.id}`} className={`flex items-center gap-3 rounded-lg px-2 py-2 ${person.id === user?.id ? "bg-primary/20" : "hover:bg-white/5"}`}>
                        <span className="w-6 text-center text-sm font-bold tabular-nums">{person.place}</span>
                        <Avatar className="h-9 w-9"><AvatarImage src={person.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{person.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                        <span className="flex min-w-0 flex-1 items-center gap-1 text-sm font-medium"><span className="truncate">{person.id === user?.id ? "You" : person.username}</span><PixelBadge userId={person.id} /></span>
                        <AuraOrb stage={person.stage} className="h-4 w-4" /><span className="w-10 text-right text-sm font-bold tabular-nums">{person.aura}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </Card>
            )}

            <Card className="p-4">
              <h2 className="mb-2 font-semibold">How Aura grows</h2>
              <ul className="space-y-1 text-sm">{EARN.map(([what, points]) => <li key={what} className="flex justify-between gap-3"><span>{what}</span><b>+{points}</b></li>)}</ul>
              <p className="mt-3 text-xs text-muted-foreground">One person can add at most 30 to you each month, and brand-new accounts don't count. Aura can't be bought, and plans don't speed it up.</p>
            </Card>

            <Card className="p-4">
              <h2 className="mb-2 font-semibold">The stages</h2>
              <ul className="space-y-3">{STAGES.map((stage) => (
                <li key={stage.id} className="flex items-center gap-4 pl-2 text-sm"><AuraOrb stage={stage.id} className="h-6 w-6" /><span className="flex-1"><b>{stage.name}</b> <span className="text-muted-foreground">from {stage.from}</span></span><span>{stage.tokens > 0 && `${stage.tokens} tokens`}</span></li>
              ))}</ul>
              <p className="mt-3 text-xs text-muted-foreground">You get your stage's tokens and a trophy when the month ends. Tokens can't be sold, sent or turned into money.</p>
            </Card>

            {mine.trophies.length > 0 && <Card className="p-4"><h2 className="mb-3 font-semibold">Your trophies</h2><Trophies trophies={mine.trophies} recaps /></Card>}
            {mine.joined && !mine.barred && <div className="text-center"><Button variant="ghost" size="sm" disabled={busy} onClick={() => void join(false)}>Hide my Aura and leave the league</Button></div>}
          </>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default Aura;
