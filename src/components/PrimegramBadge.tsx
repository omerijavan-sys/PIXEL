import { useEffect, useState } from "react";
import { BadgeCheck, Crown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

/** Badges and premium tiers come from Primegram X (the parent account); PIXEL only reads them. */
export type PrimegramStatus = { badge: string | null; premium_tier: string | null; is_verified: boolean; premium_active: boolean };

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

const BADGE_COLOURS: Record<string, string> = {
  blue: "text-sky-500",
  gold: "text-amber-400",
  black: "text-zinc-900 dark:text-zinc-100",
  grey: "text-zinc-400",
  gray: "text-zinc-400",
};
const TIER_LABEL: Record<string, string> = { standard: "Standard", pro: "Pro", ultra: "Ultra", max: "Max", icons: "Icons" };

export function PrimegramBadge({ userId, className = "h-4 w-4" }: { userId: string | null | undefined; className?: string }) {
  const [status, setStatus] = useState<PrimegramStatus | null>(null);
  useEffect(() => {
    let active = true;
    if (userId) void lookup(userId).then((s) => active && setStatus(s));
    return () => { active = false; };
  }, [userId]);
  if (!status) return null;
  const tier = status.premium_active ? status.premium_tier : null;
  const colour = status.badge ? BADGE_COLOURS[status.badge] ?? "text-sky-500" : status.is_verified || tier ? "text-sky-500" : null;
  if (!colour) return null;
  const label = tier ? `Primegram ${TIER_LABEL[tier] ?? tier}` : "Primegram Verified";
  return (
    <span title={label} className="inline-flex shrink-0 items-center">
      {tier === "max" || tier === "icons"
        ? <Crown aria-label={label} className={`${className} ${colour}`} />
        : <BadgeCheck aria-label={label} className={`${className} ${colour}`} />}
    </span>
  );
}
