import { FormEvent, useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { AccountData } from "@/components/AccountData";
import { DateInput } from "@/components/DateInput";
import { Logo } from "@/components/Logo";
import { PageLoader } from "@/components/PageLoader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { setDeactivated, type AccountStatus } from "@/lib/account";
import { ageOn, spellDate, todayIso } from "@/lib/dates";
import { db, errMessage } from "@/lib/db";
import { legalPaths, MINIMUM_AGE, TERMS_VERSION } from "@/lib/legal";
import { reasonLabel } from "@/lib/reports";
import { disablePush } from "@/lib/push";
import { supabase } from "@/integrations/supabase/client";
import { dateLocale, tr, trRich } from "@/lib/i18n";

const OPEN_PATHS = new Set<string>([...legalPaths, "/about", "/reset-password"]);
/** Remembers that this account was fine last time, so the app opens without waiting for the check. */
const CLEARED_KEY = "pixel-account-cleared";
const isClear = (status: AccountStatus) =>
  !status.deleted && !status.deactivated && !status.suspension && !status.too_young && status.has_birth_date && status.terms_accepted;

/** Holds signed-in people back until they've given their age and agreed to the terms, or while suspended. */
export function AccountGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const userId = user?.id;
  const [checked, setChecked] = useState<{ userId: string; status: AccountStatus | null } | null>(null);

  const check = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await db.rpc("my_account_status", { _terms_version: TERMS_VERSION });
    // If the check itself fails, let people in: the database still enforces suspensions and age.
    if (error) console.error("[account] Could not check account status", error);
    const status = (data ?? null) as AccountStatus | null;
    // Announces new sign-ins to all of this person's devices.
    void db.rpc("check_sign_ins").then(({ error: signInError }) => {
      if (signInError) console.error("[account] Could not check sign-ins", signInError);
    });
    if (status) {
      if (isClear(status)) localStorage.setItem(CLEARED_KEY, `${userId}:${TERMS_VERSION}`);
      else localStorage.removeItem(CLEARED_KEY);
    }
    // A failed re-check must not lift a screen that is already showing.
    setChecked((current) => (!status && current?.userId === userId ? current : { userId, status }));
  }, [userId]);

  useEffect(() => {
    void check();
    const onVisible = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [check]);

  if (!userId || OPEN_PATHS.has(pathname.replace(/\/$/, ""))) return <>{children}</>;
  if (checked?.userId !== userId) {
    return localStorage.getItem(CLEARED_KEY) === `${userId}:${TERMS_VERSION}` ? <>{children}</> : <PageLoader />;
  }
  const { status } = checked;
  if (!status || isClear(status)) return <>{children}</>;
  if (status.deleted) return <DeletedScreen onChange={check} />;
  if (status.suspension || status.too_young) return <BlockedScreen status={status} onChange={check} />;
  if (status.deactivated) return <DeactivatedScreen onChange={check} />;
  return <ConfirmScreen needsBirthDate={!status.has_birth_date} onChange={check} />;
}

function Screen({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  return (
    <div className="relative z-10 flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-4 text-center">
          <div className="flex justify-center"><Logo /></div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {children}
          <Button type="button" variant="ghost" className="w-full" onClick={() => void disablePush().catch(() => undefined).then(() => supabase.auth.signOut({ scope: "local" }))}>{tr("Sign out")}</Button>
        </CardContent>
      </Card>
    </div>
  );
}

function ConfirmScreen({ needsBirthDate, onChange }: { needsBirthDate: boolean; onChange: () => Promise<void> }) {
  const [birthDate, setBirthDate] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !agreed || (needsBirthDate && !birthDate)) return;
    setBusy(true);
    const { error } = await db.rpc("confirm_account", { _birth_date: birthDate || null, _terms_version: TERMS_VERSION });
    if (error) {
      console.error("[account] Could not confirm account", error);
      toast.error(error.code === "P0001" ? errMessage(error) : tr("Could not save. Try again."));
    } else await onChange();
    setBusy(false);
  };

  return (
    <Screen title={needsBirthDate ? tr("Before you continue") : tr("Our terms have changed")}
      description={needsBirthDate ? tr("Enter your date of birth. You must be at least {MINIMUM_AGE} to use PIXEL. Nobody else will see it.", { MINIMUM_AGE }) : tr("Read the new terms and agree to keep using PIXEL.")}>
      <form onSubmit={submit} className="space-y-4">
        {needsBirthDate && (
          <div className="space-y-2">
            <DateInput id="birth-date" label={tr("Date of birth")} required min="1905-01-01" max={todayIso()} value={birthDate} onChange={setBirthDate} />
            {birthDate && (
              <p className="rounded-lg bg-muted p-3 text-sm">
                {trRich("You were born on <b>{date}</b>, so you're {age}. Check it before you continue: it can't be changed later.", { b: (inner) => <strong key="date">{inner}</strong> }, { date: spellDate(birthDate), age: ageOn(birthDate, todayIso()) })}
              </p>
            )}
          </div>
        )}
        <div className="flex items-start gap-3 text-sm">
          <Checkbox id="agree-terms" checked={agreed} onCheckedChange={(value) => setAgreed(value === true)} className="mt-0.5" />
          <label htmlFor="agree-terms">
            {trRich("I agree to the <terms>Terms of Service</terms> and <rules>Community Rules</rules>, and I've read the <privacy>Privacy Policy</privacy>. If I'm under 18, a parent or guardian has given me permission.", {
              terms: (t) => <Link to="/terms" className="text-primary underline">{t}</Link>,
              rules: (t) => <Link to="/community-rules" className="text-primary underline">{t}</Link>,
              privacy: (t) => <Link to="/privacy" className="text-primary underline">{t}</Link>,
            })}
          </label>
        </div>
        <Button type="submit" className="w-full" disabled={busy || !agreed || (needsBirthDate && !birthDate)}>{busy ? tr("Saving…") : tr("Continue")}</Button>
      </form>
    </Screen>
  );
}

function BlockedScreen({ status, onChange }: { status: AccountStatus; onChange: () => Promise<void> }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { suspension, appeal } = status;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !message.trim()) return;
    setBusy(true);
    const { error } = await db.rpc("submit_appeal", { _message: message.trim() });
    if (error) {
      console.error("[account] Could not send appeal", error);
      toast.error(error.code === "P0001" ? errMessage(error) : tr("Could not send your appeal. Try again."));
    } else {
      toast.success(tr("Appeal sent"));
      await onChange();
    }
    setBusy(false);
  };

  return (
    <Screen title={suspension ? tr("Your account is suspended") : tr("You need to be {MINIMUM_AGE} to use PIXEL", { MINIMUM_AGE })}
      description={suspension
        ? trRich(suspension.until
            ? "Reason: {reason}. It ends on {date}. Other people can't see what you've posted. Read the <rules>Community Rules</rules>."
            : "Reason: {reason}. It has no end date. Other people can't see what you've posted. Read the <rules>Community Rules</rules>.", { rules: (t) => <Link to="/community-rules" className="text-primary underline">{t}</Link> }, { reason: reasonLabel(suspension.reason), date: suspension.until && new Date(suspension.until).toLocaleString(dateLocale) })
        : tr("The date of birth you gave says you're too young. Other people can't see your account.")}>
      {appeal === "pending" ? (
        <p className="rounded-lg bg-muted p-3 text-center text-sm">{tr("We've got your appeal and a person will review it.")}</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {appeal === "declined" && <p className="text-sm text-muted-foreground">{tr("Your last appeal was declined.")}</p>}
          <Textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1000} aria-label={tr("Your appeal")}
            placeholder={suspension ? tr("Tell us why you think this is a mistake") : tr("Entered the wrong date? Tell us here")} />
          <Button type="submit" className="w-full" disabled={busy || !message.trim()}>{busy ? tr("Sending…") : tr("Send appeal")}</Button>
        </form>
      )}
      <AccountData />
    </Screen>
  );
}

function DeactivatedScreen({ onChange }: { onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const reactivate = async () => {
    setBusy(true);
    try {
      await setDeactivated(false);
    } catch (error) {
      console.error("[account] Could not reactivate", error);
      toast.error(tr("Could not reactivate your account. Try again."));
    }
    await onChange();
    setBusy(false);
  };
  return (
    <Screen title={tr("Your account is deactivated")} description={tr("People can't see your profile, posts or comments. Everything is still here.")}>
      <Button className="w-full" disabled={busy} onClick={() => void reactivate()}>{busy ? tr("Reactivating…") : tr("Reactivate")}</Button>
      <AccountData />
    </Screen>
  );
}

function DeletedScreen({ onChange }: { onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const restart = async () => {
    setBusy(true);
    const { error } = await db.rpc("restart_account");
    const { error: profileError } = error ? { error } : await db.rpc("ensure_profile");
    if (profileError) {
      console.error("[account] Could not start again", profileError);
      toast.error(tr("Could not start again. Try again."));
    }
    await onChange();
    setBusy(false);
  };
  return (
    <Screen title={tr("You deleted your PIXEL account")} description={tr("Your old profile, posts and messages are gone. You can start again with an empty account.")}>
      <Button className="w-full" disabled={busy} onClick={() => void restart()}>{busy ? tr("Setting up…") : tr("Start a new account")}</Button>
    </Screen>
  );
}
