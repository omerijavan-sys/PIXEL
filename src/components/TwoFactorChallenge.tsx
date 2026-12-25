import { FormEvent, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { authenticatorIds } from "@/lib/two-factor";
import { tr } from "@/lib/i18n";

/** Shown instead of the app until the authenticator code is accepted. */
export function TwoFactorChallenge({ session }: { session: Session }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    let message = tr("That code didn't work. Check your authenticator app and try again.");
    for (const factorId of authenticatorIds(session)) {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (!verifyError) return; // AuthProvider sees the upgraded session and opens the app.
      if (verifyError.code !== "mfa_verification_failed") message = verifyError.message;
    }
    setError(message);
    setCode("");
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-4 text-center">
          <div className="flex justify-center"><Logo /></div>
          <CardTitle>{tr("Enter your code")}</CardTitle>
          <CardDescription>{tr("Open your authenticator app and type the 6-digit code for PIXEL.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={verify} className="space-y-4">
            <Input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} autoFocus
              inputMode="numeric" autoComplete="one-time-code" placeholder="123456" aria-label={tr("Authenticator code")}
              aria-invalid={Boolean(error)} className="h-12 text-center text-xl tracking-[0.4em]" />
            {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>{busy ? tr("Checking…") : tr("Continue")}</Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => void supabase.auth.signOut({ scope: "local" })}>
              {tr("Use a different account")}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
