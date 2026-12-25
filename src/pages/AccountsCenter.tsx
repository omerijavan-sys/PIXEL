import { useEffect, useState } from "react";
import { Copy, Link2, ShieldCheck, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { dateLocale, tr } from "@/lib/i18n";
import {
  APP_LABEL, APPS, makeLinkCode, peekLinkCode, redeemLinkCode, unlinkCenterAccount, useAccountsCenter,
  type CenterAccount,
} from "@/lib/accounts-center";

type Shown = Pick<CenterAccount, "apps" | "email_hint"> & { is_me?: boolean };

function AccountRow({ account, onUnlink }: { account: Shown; onUnlink?: () => void }) {
  const first = APPS.map((a) => account.apps[a]).find(Boolean);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {first?.avatar ? <img src={first.avatar} alt="" className="h-10 w-10 rounded-full object-cover" />
          : <div className="grid h-10 w-10 place-items-center rounded-full bg-muted font-bold">{(first?.name || "?").slice(0, 1).toUpperCase()}</div>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{first?.name || tr("Account")}{account.is_me ? ` ${tr("(you)")}` : ""}</p>
          <p className="truncate text-xs text-muted-foreground">{account.email_hint || tr("No email")}</p>
        </div>
        {onUnlink && <Button size="sm" variant="outline" onClick={onUnlink}><Unlink className="me-1 h-4 w-4" /> {tr("Unlink")}</Button>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {APPS.map((a) => {
          const p = account.apps[a];
          return (
            <span key={a} className={`rounded-full px-2 py-1 text-[11px] ${p ? "bg-primary/15" : "bg-muted text-muted-foreground"}`}>
              {APP_LABEL[a]}{p?.handle ? ` @${p.handle}` : p ? "" : `: ${tr("not set up")}`}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** One Accounts Center for PIXEL, Primegram X, XORA and Nuron. */
const AccountsCenter = () => {
  const { center, error, reload } = useAccountsCenter();
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [left, setLeft] = useState(0);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ account: Shown; already: boolean } | null>(null);

  useEffect(() => {
    if (!code) return;
    const tick = () => {
      const s = Math.max(0, Math.round((new Date(code.expires_at).getTime() - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setCode(null);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [code]);

  const showCode = async () => {
    setBusy(true);
    try { setCode(await makeLinkCode()); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };

  const check = async () => {
    setBusy(true);
    const r = await peekLinkCode(typed);
    setBusy(false);
    if (!r.ok || !r.account) return toast.error(r.error || tr("That code didn't work"));
    setPreview({ account: r.account, already: !!r.already_linked });
  };

  const link = async () => {
    setBusy(true);
    const r = await redeemLinkCode(typed);
    setBusy(false);
    if (!r.ok) return toast.error(r.error || tr("That code didn't work"));
    toast.success(tr("Accounts linked"));
    setPreview(null);
    setTyped("");
    void reload();
  };

  const unlink = async (a: CenterAccount) => {
    if (!window.confirm(tr("Unlink this account? Neither account will be able to post to the other's apps any more."))) return;
    try { await unlinkCenterAccount(a.user_id); toast.success(tr("Unlinked")); void reload(); } catch (e) { toast.error((e as Error).message); }
  };

  const me = center?.accounts.find((a) => a.is_me);
  const linked = center?.accounts.filter((a) => !a.is_me) ?? [];
  const minutes = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <div className="min-h-screen pb-24">
      <Header />
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Link2 className="h-6 w-6" /> {tr("Accounts Center")}</h1>
        <p className="text-sm text-muted-foreground">{tr("Link your PIXEL, Primegram X, XORA and Nuron accounts, even ones on different Gmail addresses. Linked accounts can share a new post to each other's apps when you tick them. Each app keeps its own plans and badges.")}</p>
        {error && <p className="text-sm text-destructive">{error}</p>}

        {me && <Card className="p-4"><p className="mb-3 font-semibold">{tr("This account")}</p><AccountRow account={me} /></Card>}

        <Card className="space-y-4 p-4">
          <p className="font-semibold">{tr("Linked accounts ({count} of 5)", { count: linked.length })}</p>
          {linked.length === 0 && <p className="text-sm text-muted-foreground">{tr("Nothing linked yet.")}</p>}
          {linked.map((a) => <AccountRow key={a.user_id} account={a} onUnlink={() => unlink(a)} />)}
        </Card>

        <Card className="space-y-3 p-4">
          <p className="font-semibold">{tr("Link another account")}</p>
          <ol className="list-decimal space-y-1 ps-4 text-xs text-muted-foreground">
            <li>{tr("Show a code here.")}</li>
            <li>{tr("Sign in to your other account in any of the four apps, open Accounts Center there and type the code.")}</li>
          </ol>
          {code ? (
            <div className="space-y-2 text-center">
              <p className="font-mono text-3xl tracking-[0.3em]">{code.code}</p>
              <p className="text-xs text-muted-foreground">{tr("Works once, for {minutes}. Never give it to anyone else.", { minutes })}</p>
              <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(code.code); toast.success(tr("Copied")); }}><Copy className="me-1 h-4 w-4" /> {tr("Copy")}</Button>
            </div>
          ) : (
            <Button className="w-full" disabled={busy || linked.length >= 5} onClick={showCode}>{linked.length >= 5 ? tr("Unlink one first") : tr("Show my code")}</Button>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">{tr("Got a code from your other account?")}</p>
            <div className="flex gap-2">
              <Input value={typed} onChange={(e) => { setTyped(e.target.value.toUpperCase()); setPreview(null); }} placeholder="····-····" maxLength={9} className="font-mono tracking-widest" />
              <Button variant="outline" disabled={busy || typed.replace(/[^A-Za-z0-9]/g, "").length !== 8} onClick={check}>{tr("Check")}</Button>
            </div>
          </div>

          {preview && (
            <div className="space-y-3">
              <AccountRow account={preview.account} />
              {preview.already ? <p className="text-sm text-muted-foreground">{tr("You're already linked with this account.")}</p> : (
                <>
                  <div className="flex gap-2 rounded-md bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span>{tr("Only link accounts that are both yours. Once linked, each account can post to the other's apps. Either one can unlink at any time.")}</span>
                  </div>
                  <Button className="w-full" disabled={busy} onClick={link}>{tr("Link this account")}</Button>
                </>
              )}
            </div>
          )}
        </Card>

        {!!center?.recent.length && (
          <Card className="space-y-1 p-4">
            <p className="mb-2 font-semibold">{tr("Recent sharing between accounts")}</p>
            {center.recent.map((r, i) => (
              <p key={i} className="text-xs text-muted-foreground">
                {new Date(r.created_at).toLocaleString(dateLocale, { dateStyle: "medium", timeStyle: "short" })}:{" "}
                {r.to_me
                  ? tr("a linked account shared a post here from {from} to {to}", { from: APP_LABEL[r.source_app], to: APP_LABEL[r.target_app] })
                  : tr("you shared a post from {from} to {to}", { from: APP_LABEL[r.source_app], to: APP_LABEL[r.target_app] })}
                {r.status === "failed" ? ` ${tr("(didn't go)")}` : ""}
              </p>
            ))}
          </Card>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default AccountsCenter;
