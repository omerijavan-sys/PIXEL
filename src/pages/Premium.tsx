import { useEffect, useState } from "react";
import { Crown } from "lucide-react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimegramBadge } from "@/components/PrimegramBadge";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Plan = { tier: string; price_kes: number };
type Mine = { badge: string | null; premium_tier: string | null; premium_until: string | null; is_verified: boolean; is_official: boolean };
const activeNow = (m: Mine | null) => !!m?.premium_until && new Date(m.premium_until).getTime() > Date.now();

const PRIMEGRAM_URL = "https://primegramx.co.ke";

/** Primegram X owns subscriptions and badges; PIXEL shows them and sends people there to upgrade. */
const Premium = () => {
  const { user } = useAuth();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [mine, setMine] = useState<Mine | null>(null);

  useEffect(() => {
    void (async () => {
      const [p, m] = await Promise.all([
        supabase.rpc("primegram_plans" as never),
        supabase.rpc("my_primegram" as never),
      ]);
      setPlans(((p.data as unknown as Plan[]) ?? []).filter((x) => x.price_kes > 0));
      setMine(((m.data as unknown as Mine[]) ?? [])[0] ?? null);
    })();
  }, [user?.id]);

  return (
    <div className="min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Crown className="h-6 w-6" /> Primegram Premium</h1>
        <p className="text-sm text-muted-foreground">Your badge and plan come from your Primegram X account and show up here in PIXEL automatically.</p>
        <Card className="space-y-1 p-4">
          <div className="flex items-center gap-2 font-semibold">Your status <PrimegramBadge userId={user?.id} className="h-5 w-5" /></div>
          <p className="text-sm text-muted-foreground">
            {activeNow(mine)
              ? `${mine?.premium_tier} plan · until ${new Date(mine!.premium_until!).toLocaleDateString()}`
              : mine?.is_verified || mine?.badge ? "Verified on Primegram X" : "No Primegram plan yet"}
          </p>
        </Card>
        {plans.map((plan) => (
          <Card key={plan.tier} className="flex items-center justify-between p-4">
            <div>
              <p className="font-semibold capitalize">{plan.tier}</p>
              <p className="text-sm text-muted-foreground">KES {Number(plan.price_kes).toLocaleString()} / month</p>
            </div>
            {activeNow(mine) && mine?.premium_tier === plan.tier ? <span className="text-sm font-medium">Current</span> : null}
          </Card>
        ))}
        <Button asChild className="w-full"><a href={PRIMEGRAM_URL} target="_blank" rel="noreferrer">Manage plan on Primegram X</a></Button>
      </main>
      <BottomNav />
    </div>
  );
};

export default Premium;
