import { useEffect, useState } from "react";
import { EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

/** Brings back every post you have hidden. */
export function HiddenPosts() {
  const { user } = useAuth();
  const userId = user?.id;
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let current = true;
    void db.from("hidden_posts").select("post_id", { count: "exact", head: true }).eq("user_id", userId).then(({ count: found, error }) => {
      if (error) console.error("[privacy] Could not count hidden posts", error);
      else if (current) setCount(found ?? 0);
    });
    return () => { current = false; };
  }, [userId]);

  if (!count) return null;
  const showAll = async () => {
    setBusy(true);
    const { error } = await db.from("hidden_posts").delete().eq("user_id", userId);
    setBusy(false);
    if (error) return void toast.error(tr("Couldn't bring them back. Try again."));
    setCount(0);
    toast.success(tr("Hidden posts are back in your feed"));
  };
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <EyeOff className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div><p className="text-sm font-medium">{tr("Hidden posts")}</p><p className="text-xs text-muted-foreground">{count === 1 ? tr("You've hidden {count} post from your feed. Nobody else knows", { count }) : tr("You've hidden {count} posts from your feed. Nobody else knows", { count })}</p></div>
      </div>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void showAll()}>{tr("Show again")}</Button>
    </div>
  );
}
