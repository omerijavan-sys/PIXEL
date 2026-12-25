import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { tr, trText } from "@/lib/i18n";

/** One thing Aurora AI or the team took down, from public.ai_mod_my_removals(). */
type Removal = {
  id: string; app: "primegram" | "xora" | "pixel"; kind: string; reason: string | null; excerpt: string | null;
  status: "removed" | "confirmed" | "restored"; created_at: string; appealed: boolean; can_appeal: boolean;
};

const THING: Record<string, () => string> = {
  post: () => tr("post"), reel: () => tr("reel"), story: () => tr("story"), comment: () => tr("comment"), reply: () => tr("comment"),
};

/** Posts, reels, stories and comments Aurora AI removed, with a way to ask a person to look again. */
export function RemovedContent() {
  const { user } = useAuth();
  const userId = user?.id;
  const [rows, setRows] = useState<Removal[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await db.schema("public").rpc("ai_mod_my_removals");
    if (error) return void console.error("[privacy] Could not load removed content", error);
    setRows(((data ?? []) as Removal[]).filter((r) => r.app === "pixel"));
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  if (!rows.length) return null;
  const send = async (id: string) => {
    const message = text.trim();
    if (message.length < 10) return void toast.error(tr("Write at least 10 characters so we understand"));
    setBusy(true);
    const { error } = await db.schema("public").rpc("ai_mod_appeal", { _id: id, _message: message });
    setBusy(false);
    if (error) return void toast.error(errMessage(error));
    toast.success(tr("Sent. A person from the PIXEL team will look at it."));
    setOpen(null); setText("");
    await load();
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <ShieldAlert className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div><p className="text-sm font-medium">{tr("Removed content")}</p><p className="text-xs text-muted-foreground">{tr("Aurora AI removes posts that break the Community Rules. If it got one wrong, ask for a review within 30 days.")}</p></div>
      </div>
      {rows.map((r) => (
        <div key={r.id} className="space-y-2 rounded-lg border border-border/50 p-3">
          <p className="text-sm font-medium">{tr("Your {thing} was removed", { thing: (THING[r.kind] ?? THING.post)() })}
            <span className="text-xs font-normal text-muted-foreground"> · {formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}</span></p>
          {r.excerpt && <p className="truncate text-xs text-muted-foreground">“{r.excerpt}”</p>}
          {r.reason && <p className="text-xs text-muted-foreground">{tr("Why: {reason}", { reason: trText(r.reason) })}</p>}
          {r.status === "restored" ? <p className="text-xs font-medium text-emerald-500">{tr("Put back after a review")}</p>
            : r.status === "confirmed" ? <p className="text-xs font-medium">{tr("Reviewed: the removal stands")}</p>
            : r.appealed ? <p className="text-xs font-medium">{tr("Waiting for a review")}</p> : null}
          {r.can_appeal && (open === r.id ? (
            <div className="space-y-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} aria-label={tr("Why should it come back?")}
                placeholder={tr("Why should it come back?")} className="w-full rounded-md border border-border bg-background p-2 text-sm" />
              <div className="flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => void send(r.id)}>{tr("Ask for a review")}</Button>
                <Button size="sm" variant="outline" onClick={() => { setOpen(null); setText(""); }}>{tr("Cancel")}</Button>
              </div>
            </div>
          ) : <Button size="sm" variant="outline" onClick={() => { setOpen(r.id); setText(""); }}>{tr("Ask for a review")}</Button>)}
        </div>
      ))}
    </div>
  );
}
