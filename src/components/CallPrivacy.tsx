import { useEffect, useState } from "react";
import { Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

const CHOICES = { everyone: tr("Everyone"), connections: tr("Friends and people I follow"), nobody: tr("No one") };
type Choice = keyof typeof CHOICES;

/** Who can call you. The database enforces it, with the same default. */
export function CallPrivacy() {
  const { user } = useAuth();
  const userId = user?.id;
  const [choice, setChoice] = useState<Choice | "failed" | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    void db.from("contact_settings").select("calls_from").eq("user_id", userId).maybeSingle().then(({ data, error }) => {
      if (!current) return;
      if (error) console.error("[privacy] Could not load who can call you", error);
      setChoice(error ? "failed" : (data as { calls_from: Choice } | null)?.calls_from ?? "connections");
    });
    return () => { current = false; };
  }, [userId, attempt]);

  const save = async (next: Choice) => {
    const before = choice;
    setChoice(next);
    setSaving(true);
    const { error } = await db.from("contact_settings").upsert({ user_id: userId, calls_from: next });
    setSaving(false);
    if (!error) return void toast.success(tr("Saved##done"));
    console.error("[privacy] Could not save who can call you", error);
    setChoice(before);
    toast.error(tr("Couldn't save that. Try again."));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Phone className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div><p id="calls-from" className="text-sm font-medium">{tr("Who can call you")}</p><p className="text-xs text-muted-foreground">{tr("Others can still message you. Anyone you call can call you back for a day, unless you choose No one")}</p></div>
      </div>
      {choice === "failed" ? <Button variant="outline" size="sm" onClick={() => { setChoice(null); setAttempt((n) => n + 1); }}>{tr("Couldn't load this. Try again")}</Button> : (
        <Select value={choice ?? ""} disabled={!choice || saving} onValueChange={(value) => void save(value as Choice)}>
          <SelectTrigger aria-labelledby="calls-from"><SelectValue placeholder={tr("Loading…")} /></SelectTrigger>
          <SelectContent>{Object.entries(CHOICES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
      )}
    </div>
  );
}
