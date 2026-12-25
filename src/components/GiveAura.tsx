import { useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { db, errMessage } from "@/lib/db";
import { tr } from "@/lib/i18n";

/** Everyone has 3 to give each day. They can't be saved up. */
export function GiveAura({ userId, username, compact = false }: { userId: string; username: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [given, setGiven] = useState(false);
  const give = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("give_aura", { _to: userId });
    setBusy(false);
    if (error) return toast.error(errMessage(error, tr("Couldn't give Aura. Try again.")));
    setGiven(true);
    toast.success((data === 0 ? tr("You gave @{username} Aura. That was your last today.", { username }) : tr("You gave @{username} Aura. {data} left today.", { username, data })));
  };
  return (
    <Button variant={compact ? "ghost" : "outline"} size={compact ? "icon" : "default"} disabled={busy || given} onClick={() => void give()}
      aria-label={given ? tr("You gave @{username} Aura", { username }) : tr("Give @{username} Aura", { username })} title={tr("Give Aura")}>
      <Sparkles className={`h-4 w-4 text-amber-300 ${given ? "fill-amber-300" : ""} ${compact ? "" : "mr-1"}`} />{!compact && (given ? tr("Aura given") : tr("Give Aura"))}
    </Button>
  );
}
