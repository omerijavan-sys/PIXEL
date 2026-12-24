import { useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { db, errMessage } from "@/lib/db";

/** Everyone has 3 to give each day. They can't be saved up. */
export function GiveAura({ userId, username, compact = false }: { userId: string; username: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [given, setGiven] = useState(false);
  const give = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("give_aura", { _to: userId });
    setBusy(false);
    if (error) return toast.error(errMessage(error, "Couldn't give Aura. Try again."));
    setGiven(true);
    toast.success(`You gave @${username} Aura. ${data === 0 ? "That was your last today." : `${data} left today.`}`);
  };
  return (
    <Button variant={compact ? "ghost" : "outline"} size={compact ? "icon" : "default"} disabled={busy || given} onClick={() => void give()}
      aria-label={given ? `You gave @${username} Aura` : `Give @${username} Aura`} title="Give Aura">
      <Sparkles className={`h-4 w-4 text-amber-300 ${given ? "fill-amber-300" : ""} ${compact ? "" : "mr-1"}`} />{!compact && (given ? "Aura given" : "Give Aura")}
    </Button>
  );
}
