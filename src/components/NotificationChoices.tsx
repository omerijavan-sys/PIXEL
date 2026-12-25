import { useEffect, useState } from "react";
import { BellOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

// The database knows which notices belong to each of these: notification_kind().
const KINDS = [
  ["messages", tr("Messages"), tr("New messages and group chats")],
  ["reactions", tr("Reactions"), tr("On your posts, reels and comments")],
  ["comments", tr("Comments"), tr("And replies to yours")],
  ["mentions", tr("Mentions and tags"), tr("When someone names or tags you")],
  ["followers", tr("Followers"), tr("New followers and accepted requests")],
  ["friends", tr("Friends"), tr("Friend requests and new friends")],
  ["stories", tr("Stories"), tr("Replies and reactions to your story")],
  ["events", tr("Events"), tr("Invitations")],
  ["aura", tr("Aura and crews"), tr("Gifts, results and crew news")],
] as const;

/** Turn kinds of notification off, both in the app and on your phone. */
export function NotificationChoices() {
  const { user } = useAuth();
  const userId = user?.id;
  const [open, setOpen] = useState(false);
  const [quiet, setQuiet] = useState<string[] | "failed" | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId || !open) return;
    let current = true;
    void db.from("contact_settings").select("quiet").eq("user_id", userId).maybeSingle().then(({ data, error }) => {
      if (!current) return;
      if (error) console.error("[notifications] Could not load your choices", error);
      setQuiet(error ? "failed" : (data as { quiet: string[] } | null)?.quiet ?? []);
    });
    return () => { current = false; };
  }, [userId, open, attempt]);

  const toggle = async (kind: string, on: boolean) => {
    if (!Array.isArray(quiet)) return;
    const next = on ? quiet.filter((other) => other !== kind) : [...quiet, kind];
    setQuiet(next);
    setSaving(true);
    const { error } = await db.from("contact_settings").upsert({ user_id: userId, quiet: next });
    setSaving(false);
    if (!error) return;
    console.error("[notifications] Could not save your choices", error);
    setQuiet(quiet);
    toast.error(tr("Couldn't save that. Try again."));
  };

  return (
    <Card className="mb-6">
      <CardContent className="p-4">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 text-start">
          <BellOff className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{tr("Choose your notifications")}</span><span className="block text-xs text-muted-foreground">{tr("Turn off the ones you don't want")}</span></span>
          <span className="text-xs font-semibold text-primary">{open ? tr("Close") : tr("Open")}</span>
        </button>
        {open && (quiet === "failed" ? <Button variant="outline" size="sm" className="mt-4" onClick={() => { setQuiet(null); setAttempt((n) => n + 1); }}>{tr("Couldn't load this. Try again")}</Button> : (
          <div className="mt-4 space-y-4 border-t border-border pt-4">
            {KINDS.map(([kind, label, description]) => (
              <div key={kind} className="flex items-center justify-between gap-4">
                <label htmlFor={`notify-${kind}`}><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted-foreground">{description}</span></label>
                <Switch id={`notify-${kind}`} checked={Array.isArray(quiet) && !quiet.includes(kind)} disabled={!quiet || saving} onCheckedChange={(on) => void toggle(kind, on)} />
              </div>
            ))}
            <p className="text-xs text-muted-foreground">{tr("You always hear about calls, message and follow requests, group invites, sign-ins, your plan and safety. You can mute a single group inside it.")}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
