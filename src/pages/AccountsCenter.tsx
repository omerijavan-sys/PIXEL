import { useCallback, useEffect, useState } from "react";
import { Copy, Link2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimegramBadge } from "@/components/PrimegramBadge";
import { supabase } from "@/integrations/supabase/client";
import { db, errMessage } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { tr } from "@/lib/i18n";

type Linked = { user_id: string; username: string; display_name: string | null; avatar_url: string | null; premium_tier: string | null; premium_until: string | null };

const PRIMEGRAM_URL = "https://primegramx.co.ke";

/** Primegram X (the parent) owns account linking; PIXEL talks to the same link system. */
const AccountsCenter = () => {
  const [linked, setLinked] = useState<Linked[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await db.schema("public").rpc("my_linked_accounts");
    setLinked((data as Linked[]) ?? []);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const makeCode = async () => {
    setBusy(true);
    try {
      const { data, error } = await db.schema("public").rpc("account_link_code");
      if (error) throw error;
      setCode(String(data));
    } catch (e) { toast.error(errMessage(e, tr("Couldn't create a code"))); } finally { setBusy(false); }
  };

  const accept = async () => {
    if (!input.trim()) return;
    setBusy(true);
    try {
      const { error } = await db.schema("public").rpc("account_link_accept", { _code: input.trim() });
      if (error) throw error;
      toast.success(tr("Accounts linked"));
      setInput("");
      await load();
    } catch (e) { toast.error(errMessage(e, tr("That code didn't work"))); } finally { setBusy(false); }
  };

  const unlink = async (id: string) => {
    if (!window.confirm(tr("Unlink this account?"))) return;
    const { error } = await db.schema("public").rpc("account_unlink", { _other: id });
    if (error) return toast.error(errMessage(error));
    toast.success(tr("Unlinked"));
    await load();
  };

  return (
    <div className="min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Link2 className="h-6 w-6" /> {tr("Accounts Center")}</h1>
        <p className="text-sm text-muted-foreground">{tr("PIXEL and Primegram X are one family. Link your accounts to keep them together. Each app has its own plans and badges.")}</p>

        <Card className="space-y-3 p-4">
          <p className="font-semibold">{tr("Linked accounts")}</p>
          {linked.length === 0 && <p className="text-sm text-muted-foreground">{tr("Nothing linked yet.")}</p>}
          {linked.map((a) => (
            <div key={a.user_id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" /> : <div className="h-9 w-9 rounded-full bg-muted" />}
                <div className="min-w-0">
                  <p className="flex items-center gap-1 truncate font-medium">@{a.username}<PrimegramBadge userId={a.user_id} /></p>
                  <p className="truncate text-xs text-muted-foreground">{tr("Primegram X")}</p>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => unlink(a.user_id)}><Unlink className="mr-1 h-4 w-4" /> {tr("Unlink")}</Button>
            </div>
          ))}
        </Card>

        <Card className="space-y-3 p-4">
          <p className="font-semibold">{tr("Link a Primegram account")}</p>
          <p className="text-sm text-muted-foreground">{tr("Either way, the Primegram account proves it's yours with a one-time code that lasts a few minutes.")}</p>
          <div className="space-y-2">
            <p className="text-sm font-medium">{tr("Option 1 · Get a code here, enter it in Primegram X")}</p>
            {code ? (
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-md bg-muted p-2 text-xs">{code}</code>
                <Button size="icon" variant="outline" aria-label={tr("Copy")} onClick={() => { void navigator.clipboard.writeText(code); toast.success(tr("Copied")); }}><Copy className="h-4 w-4" /></Button>
              </div>
            ) : <Button variant="outline" disabled={busy} onClick={makeCode}>{tr("Get link code")}</Button>}
            <a href={PRIMEGRAM_URL} target="_blank" rel="noreferrer" className="block text-xs text-primary underline">{tr("Open Primegram X → Settings → Linked accounts")}</a>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{tr("Option 2 · Paste a code from Primegram X")}</p>
            <div className="flex gap-2">
              <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder={tr("Paste code")} />
              <Button disabled={busy || !input.trim()} onClick={accept}>{tr("Link")}</Button>
            </div>
          </div>
        </Card>
      </main>
      <BottomNav />
    </div>
  );
};

export default AccountsCenter;
