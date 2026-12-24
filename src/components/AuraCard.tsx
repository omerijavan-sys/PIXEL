import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { AuraOrb } from "@/components/AuraOrb";
import { useAuth } from "@/contexts/AuthContext";
import { monthName, nextStage, stageOf, type MyAura, type Trophy, type StageId } from "@/lib/aura";
import { db } from "@/lib/db";
import { daysLeft } from "@/lib/plans";

/** Where you are in this month's season, on Home. */
export function AuraCard() {
  const { user } = useAuth();
  const [mine, setMine] = useState<MyAura | null>(null);
  useEffect(() => {
    if (!user) { setMine(null); return; }
    let active = true;
    void db.rpc("my_aura").then(({ data, error }) => {
      if (error) console.error("[aura] Could not load Aura", error);
      if (active) setMine(data ?? null);
    });
    return () => { active = false; };
  }, [user]);
  if (!mine || mine.barred) return null;
  const next = nextStage(mine.aura);
  const days = daysLeft(mine.ends_at);
  return (
    <Link to="/aura" className="mt-4 flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-4 hover:bg-white/10">
      <AuraOrb stage={mine.stage} className="h-9 w-9" />
      <span className="min-w-0 flex-1 text-sm">
        <b className="block">{mine.joined ? `${stageOf(mine.stage).name} · ${mine.aura} Aura` : `${monthName(mine.month)} Aura Season`}</b>
        <span className="text-zinc-400">{!mine.joined ? "See how brightly you can glow" : `${next ? `${next.needs} to ${next.stage.name} · ` : ""}${days} ${days === 1 ? "day" : "days"} left`}</span>
      </span>
      {!mine.joined && <span className="text-sm font-semibold text-primary">Join</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
    </Link>
  );
}

export function Trophies({ trophies, recaps = false }: { trophies: Trophy[]; recaps?: boolean }) {
  return (
    <ul className="flex flex-wrap justify-center gap-3">
      {trophies.map((trophy) => (
        <li key={trophy.month} className="flex items-center gap-2 rounded-full bg-white/5 py-1.5 pl-2 pr-3 text-xs">
          <AuraOrb stage={trophy.stage} className="h-5 w-5" />
          <span><b>{stageOf(trophy.stage).name}</b> {monthName(trophy.month, true)}{trophy.place && trophy.place <= 3 ? ` · number ${trophy.place}` : ""}</span>
          {recaps && <Link to={`/aura/recap/${trophy.month}`} aria-label={`${monthName(trophy.month, true)} recap`} className="font-semibold text-primary">Recap</Link>}
        </li>
      ))}
    </ul>
  );
}

/** On a profile, for people who joined. */
export function ProfileAura({ userId }: { userId: string }) {
  const [aura, setAura] = useState<{ aura: number; stage: StageId; crew: string | null; trophies: Trophy[] } | null>(null);
  useEffect(() => {
    let active = true;
    setAura(null);
    void db.rpc("profile_aura", { _user_id: userId }).then(({ data }) => { if (active) setAura(data ?? null); });
    return () => { active = false; };
  }, [userId]);
  if (!aura) return null;
  return (
    <div className="mt-4 space-y-3">
      <Link to="/aura" className="inline-flex items-center gap-3 rounded-full bg-white/5 px-4 py-2 text-sm hover:bg-white/10">
        <AuraOrb stage={aura.stage} className="h-5 w-5" /><span><b>{stageOf(aura.stage).name}</b> · {aura.aura} Aura this month{aura.crew && ` · ${aura.crew}`}</span>
      </Link>
      {aura.trophies.length > 0 && <Trophies trophies={aura.trophies.slice(0, 6)} />}
    </div>
  );
}
