import { useCallback, useEffect, useState } from "react";
import { Copy, Link2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimegramBadge } from "@/components/PrimegramBadge";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { db, errMessage } from "@/lib/db";
import { useMyLevel } from "@/hooks/useMyLevel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Linked = { user_id: string; username: string; display_name: string | null; avatar_url: string | null; premium_tier: string | null; premium_until: string | null };

const COLOURS = ["#0866FF", "#7C4DFF", "#E91E63", "#FF5722", "#E8A800", "#22C55E", "#06B6D4", "#F43F5E", "#A855F7", "#94A3B8"];
const PRIMEGRAM_URL = "https://primegramx.co.ke";

/** Primegram X (the parent) owns account linking; PIXEL talks to the same link system. */
const AccountsCenter = () => {
  const { user } = useAuth();
  const { level } = useMyLevel();
  const [linked, setLinked] = useState<Linked[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [accent, setAccent] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await db.schema("public").rpc("my_linked_accounts");
    setLinked((data as Linked[]) ?? []);
    if (user) {
      const { data: p } = await db.from("profiles").select("accent_color").eq("id", user.id).maybeSingle();
      setAccent((p as { accent_color: string | null } | null)?.accent_color ?? null);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const makeCode = async () => {
    setBusy(true);
    try {
      const { data, error } = await db.schema("public").rpc("account_link_code");
      if (error) throw error;
      setCode(String(data));
    } catch (e) { toast.error(errMessage(e, "Couldn't create a code")); } finally { setBusy(false); }
  };

  const accept = async () => {
    if (!input.trim()) return;
    setBusy(true);
    try {
      const { error } = await db.schema("public").rpc("account_link_accept", { _code: input.trim() });
      if (error) throw error;
      toast.success("Accounts linked");
      setInput("");
      await load();
    } catch (e) { toast.error(errMessage(e, "That code didn't work")); } finally { setBusy(false); }
  };

  const unlink = async (id: string) => {
    if (!window.confirm("Unlink this account? Its badge and plan will stop showing in PIXEL.")) return;
    const { error } = await db.schema("public").rpc("account_unlink", { _other: id });
    if (error) return toast.error(errMessage(error));
    toast.success("Unlinked");
    await load();
  };

  const setColour = async (colour: string | null) => {
    if (!user) return;
    const { error } = await db.from("profiles").update({ accent_color: colour }).eq("id", user.id);
    if (error) return toast.error(errMessage(error, "Couldn't change the colour"));
    setAccent(colour);
    toast.success(colour ? "Accent colour saved" : "Accent colour removed");
  };

  return (
    <div className="min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Link2 className="h-6 w-6" /> Accounts Center</h1>
        <p className="text-sm text-muted-foreground">Link your Primegram account to PIXEL. Your badge and Premium plan then follow you across both apps.</p>

        <Card className="space-y-3 p-4">
          <p className="font-semibold">Linked accounts</p>
          {linked.length === 0 && <p className="text-sm text-muted-foreground">Nothing linked yet.</p>}
          {linked.map((a) => (
            <div key={a.user_id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" /> : <div className="h-9 w-9 rounded-full bg-muted" />}
                <div className="min-w-0">
                  <p className="flex items-center gap-1 truncate font-medium">@{a.username}<PrimegramBadge userId={a.user_id} /></p>
                  <p className="truncate text-xs text-muted-foreground">Primegram X</p>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => unlink(a.user_id)}><Unlink className="mr-1 h-4 w-4" /> Unlink</Button>
            </div>
          ))}
        </Card>

        <Card className="space-y-3 p-4">
          <p className="font-semibold">Link a Primegram account</p>
          <p className="text-sm text-muted-foreground">Either way, the Primegram account proves it's yours with a one-time code that lasts a few minutes.</p>
          <div className="space-y-2">
            <p className="text-sm font-medium">Option 1 · Get a code here, enter it in Primegram X</p>
            {code ? (
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-md bg-muted p-2 text-xs">{code}</code>
                <Button size="icon" variant="outline" aria-label="Copy" onClick={() => { void navigator.clipboard.writeText(code); toast.success("Copied"); }}><Copy className="h-4 w-4" /></Button>
              </div>
            ) : <Button variant="outline" disabled={busy} onClick={makeCode}>Get link code</Button>}
            <a href={PRIMEGRAM_URL} target="_blank" rel="noreferrer" className="block text-xs text-primary underline">Open Primegram X → Settings → Linked accounts</a>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Option 2 · Paste a code from Primegram X</p>
            <div className="flex gap-2">
              <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste code" />
              <Button disabled={busy || !input.trim()} onClick={accept}>Link</Button>
            </div>
          </div>
        </Card>

        <Card id="style" className="space-y-3 p-4">
          <p className="font-semibold">Profile style</p>
          {level >= 1 ? (
            <>
              <p className="text-sm text-muted-foreground">Pick an accent colour for the ring around your profile photo.</p>
              <div className="flex flex-wrap gap-2">
                {COLOURS.map((c) => (
                  <button key={c} aria-label={`Accent ${c}`} onClick={() => setColour(c)} className="h-8 w-8 rounded-full border-2" style={{ background: c, borderColor: accent === c ? "#fff" : "transparent", outline: accent === c ? `2px solid ${c}` : "none" }} />
                ))}
              </div>
              {accent && <Button size="sm" variant="ghost" onClick={() => setColour(null)}>Remove colour</Button>}
            </>
          ) : <p className="text-sm text-muted-foreground">Accent colours come with any Premium plan. See PIXEL Premium.</p>}
        </Card>
      </main>
      <BottomNav />
    </div>
  );
};

export default AccountsCenter;
