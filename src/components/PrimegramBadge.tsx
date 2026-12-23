import { useEffect, useId, useState } from "react";
import { Crown, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

/** Badges and premium tiers come from Primegram X (the parent account); PIXEL only reads them. */
export type PrimegramStatus = { badge: string | null; premium_tier: string | null; premium_until: string | null; is_verified: boolean; is_official: boolean };

const cache = new Map<string, PrimegramStatus | null>();
const waiting = new Map<string, Array<(s: PrimegramStatus | null) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const ids = [...waiting.keys()];
  const callbacks = new Map(waiting);
  waiting.clear();
  void (async () => {
    const found = new Map<string, PrimegramStatus>();
    try {
      const { data } = await supabase.rpc("primegram_badges" as never, { p_ids: ids } as never);
      for (const row of (data as unknown as Array<PrimegramStatus & { id: string }>) ?? []) found.set(row.id, row);
    } catch (e) {
      console.error("[primegram-badge] lookup failed", e);
    }
    for (const id of ids) {
      const status = found.get(id) ?? null;
      cache.set(id, status);
      callbacks.get(id)?.forEach((cb) => cb(status));
    }
  })();
}

function lookup(id: string): Promise<PrimegramStatus | null> {
  if (cache.has(id)) return Promise.resolve(cache.get(id) ?? null);
  return new Promise((resolve) => {
    const list = waiting.get(id) ?? [];
    list.push(resolve);
    waiting.set(id, list);
    if (!timer) timer = setTimeout(flush, 30);
  });
}

const isFuture = (d: string | null | undefined) => !!d && new Date(d).getTime() > Date.now();
/** Ultra is black on Primegram X, but that is hard to see on PIXEL's dark background, so it gets PIXEL's colours here. */
const ULTRA = "ultra";
const TIERS: Record<string, { name: string; tick: string }> = {
  standard: { name: "Standard", tick: "#0866FF" },
  pro: { name: "Pro", tick: "#8A8D91" },
  max: { name: "Max", tick: "#E8A800" },
  ultra: { name: "Ultra", tick: ULTRA },
};
const GLOW = "drop-shadow(0 0 3px rgba(255,255,255,0.6))";

const TICK_POINTS = (() => {
  const pts: string[] = [];
  for (let t = 0; t < 24; t++) {
    const r = t % 2 === 0 ? 9.8 : 8.9;
    const a = (Math.PI / 12) * t - Math.PI / 2;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
})();

/** The Primegram X tick, drawn the same way as on primegramx.co.ke except for Ultra's colours. */
function Tick({ color = "#0866FF", glow = false, className }: { color?: string; glow?: boolean; className: string }) {
  const gradient = `ultra-${useId().replace(/\W/g, "")}`;
  const paint = color === ULTRA ? `url(#${gradient})` : color;
  return (
    <svg viewBox="0 0 24 24" className={className} style={glow ? { filter: GLOW } : undefined} aria-hidden="true">
      {color === ULTRA && (
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22">
          <stop offset="0" stopColor="#8B2FF5" /><stop offset="0.5" stopColor="#F0288C" /><stop offset="1" stopColor="#FF7A1A" />
        </linearGradient>
      )}
      <polygon points={TICK_POINTS} fill={paint} stroke={paint} strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The tick a plan gives, for showing plans on sale. */
export const TierTick = ({ tier, className }: { tier: string; className: string }) => (
  <Tick color={TIERS[tier]?.tick} glow={tier === ULTRA} className={className} />
);

/** Same rules as Primegram X: official > active premium tier > legacy badge > verified. */
export function PrimegramBadge({ userId, className = "h-4 w-4" }: { userId: string | null | undefined; className?: string }) {
  const [status, setStatus] = useState<PrimegramStatus | null>(null);
  useEffect(() => {
    let active = true;
    if (userId) void lookup(userId).then((s) => active && setStatus(s));
    return () => { active = false; };
  }, [userId]);
  if (!status) return null;
  const wrap = (title: string, node: React.ReactNode) => (
    <span title={title} aria-label={title} role="img" className="inline-flex shrink-0 items-center align-middle">{node}</span>
  );
  if (status.is_official) return wrap("Official Primegram account", <ShieldCheck className={className} style={{ color: "#F5B800", filter: "drop-shadow(0 0 6px rgba(245,184,0,0.8))" }} />);
  const tier = isFuture(status.premium_until) ? TIERS[status.premium_tier ?? "standard"] : undefined;
  if (tier && tier.name !== "Standard") return wrap(`Primegram Premium ${tier.name}`, <Tick color={tier.tick} glow={tier.name === "Ultra"} className={className} />);
  switch (status.badge) {
    case "gold": return wrap("Prime Gold", <Tick color="#E8A800" className={className} />);
    case "grey": return wrap("Prime Grey", <Tick color="#8A8D91" className={className} />);
    case "black": return wrap("Founder Black", <Tick color="#111" glow className={className} />);
    case "all_access": return wrap("Prime All Access", <Crown className={className} style={{ color: "#F5B800", filter: "drop-shadow(0 0 6px rgba(236,72,153,0.8))" }} />);
  }
  if (status.is_verified) return wrap("Verified", <Tick className={className} />);
  if (tier) return wrap("Primegram Premium Standard", <Tick className={className} />);
  if (status.badge === "blue") return wrap("Verified", <Tick className={className} />);
  return null;
}
