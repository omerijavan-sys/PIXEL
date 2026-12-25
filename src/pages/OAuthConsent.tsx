import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { tr, trRich } from "@/lib/i18n";

type OAuthResult = { data: any; error: { message: string } | null };
type OAuthApi = {
  getAuthorizationDetails: (id: string) => Promise<OAuthResult>;
  approveAuthorization: (id: string) => Promise<OAuthResult>;
  denyAuthorization: (id: string) => Promise<OAuthResult>;
};
const oauth = () => (supabase.auth as unknown as { oauth: OAuthApi }).oauth;

const scopeLabel = (s: string) =>
  s === "openid" ? tr("Confirm your identity") : s === "email" ? tr("Share your email address") : s === "profile" ? tr("Share your basic profile") : tr("Additional permission requested: {s}", { s });

export default function OAuthConsent() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const authorizationId = params.get("authorization_id") ?? "";
  const [details, setDetails] = useState<any>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!authorizationId) return setError(tr("This connection request is missing or invalid."));
        const { data: sess } = await supabase.auth.getSession();
        if (!sess.session) {
          // Router paths leave out the app's base (/PIXEL/ on GitHub Pages), which a full-page "/auth" did not.
          navigate("/auth?next=" + encodeURIComponent(location.pathname + location.search), { replace: true });
          return;
        }
        setEmail(sess.session.user.email ?? sess.session.user.phone ?? null);
        const { data, error } = await oauth().getAuthorizationDetails(authorizationId);
        if (!active) return;
        if (error) return setError(error.message);
        const immediate = data?.redirect_url ?? data?.redirect_to;
        if (immediate && !data?.client) { window.location.href = immediate; return; }
        setDetails(data);
      } catch (e: any) {
        if (active) setError(e?.message ?? tr("Something went wrong."));
      }
    })();
    return () => { active = false; };
  }, [authorizationId, location.pathname, location.search, navigate]);

  async function decide(approve: boolean) {
    setBusy(true);
    try {
      const { data, error } = approve
        ? await oauth().approveAuthorization(authorizationId)
        : await oauth().denyAuthorization(authorizationId);
      if (error) throw new Error(error.message);
      const target = data?.redirect_url ?? data?.redirect_to;
      if (!target) throw new Error(tr("No redirect was returned."));
      window.location.href = target;
    } catch (e: any) {
      setBusy(false);
      setError((approve ? tr("Approval failed: {message}", { message: e?.message ?? tr("unknown error") }) : tr("Cancelling failed: {message}", { message: e?.message ?? tr("unknown error") })));
    }
  }

  const clientName = details?.client?.name ?? details?.client?.client_name ?? tr("An app");
  const scopes: string[] = String(details?.scope ?? details?.scopes ?? "").split(/[\s,]+/).filter(Boolean);

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        {error ? (
          <CardHeader>
            <CardTitle>{tr("Could not load this request")}</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        ) : !details ? (
          <CardContent className="py-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></CardContent>
        ) : (
          <>
            <CardHeader>
              <CardTitle>{tr("Connect")} {clientName} {tr("to PIXEL")}</CardTitle>
              <CardDescription>
                {clientName} {tr("will be able to read your profile, posts and notifications as you.")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {email && <p>{trRich("Signed in as <b>{email}</b>", { b: (t) => <span className="font-medium">{t}</span> }, { email })}</p>}
              {details?.redirect_uri && <p className="text-muted-foreground break-all">{tr("Returns to:")} {details.redirect_uri}</p>}
              {scopes.length > 0 && (
                <ul className="list-disc pl-5 space-y-1">{scopes.map((s) => <li key={s}>{scopeLabel(s)}</li>)}</ul>
              )}
              <p className="text-muted-foreground">{tr("This does not bypass PIXEL's permissions.")}</p>
              <div className="flex gap-2">
                <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>{tr("Approve")}</Button>
                <Button className="flex-1" variant="outline" disabled={busy} onClick={() => decide(false)}>{tr("Cancel connection")}</Button>
              </div>
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}
