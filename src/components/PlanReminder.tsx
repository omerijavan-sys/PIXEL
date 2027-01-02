import { IS_PLAY } from "@/lib/play";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BadgeIcon } from "@/components/PixelBadge";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/db";
import { daysLeft, planName, type PlanId } from "@/lib/plans";
import { tr } from "@/lib/i18n";

/** Plans don't renew by themselves, so people hear about it in the last three days. */
export function PlanReminder() {
  const { user } = useAuth();
  const [mine, setMine] = useState<{ plan: PlanId; expires_at: string } | null>(null);
  useEffect(() => {
    if (!user) { setMine(null); return; }
    let active = true;
    void db.from("memberships").select("plan, expires_at").eq("user_id", user.id).maybeSingle().then(({ data }) => { if (active) setMine(data); });
    return () => { active = false; };
  }, [user]);
  const days = mine ? daysLeft(mine.expires_at) : 0;
  if (IS_PLAY || !mine || days < 1 || days > 3) return null;
  return (
    <Link to="/premium" className="mt-4 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm hover:bg-white/10">
      <BadgeIcon kind={mine.plan} className="h-6 w-6 shrink-0" />
      <span className="flex-1">{days === 1 ? tr("Your {planName} plan ends in {days} day.", { planName: planName(mine.plan), days }) : tr("Your {planName} plan ends in {days} days.", { planName: planName(mine.plan), days })}</span>
      <span className="font-semibold text-primary">{tr("Add a month")}</span>
    </Link>
  );
}
