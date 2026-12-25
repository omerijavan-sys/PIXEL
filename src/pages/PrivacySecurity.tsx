import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, Shield, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AccountData } from "@/components/AccountData";
import { HiddenPosts } from "@/components/HiddenPosts";
import { RemovedContent } from "@/components/RemovedContent";
import { CallPrivacy } from "@/components/CallPrivacy";
import { Devices } from "@/components/Devices";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { setDeactivated } from "@/lib/account";
import { tr, trRich, trText } from "@/lib/i18n";

type AccountSettings = { is_private: boolean; profile_locked: boolean; show_activity: boolean };
type UserSummary = { id: string; username: string; avatar_url: string | null };
type FollowRequest = { requester_id: string; profile: UserSummary | null };
type BlockedAccount = { blocked_id: string; profile: UserSummary | null };
type TotpEnrollment = { id: string; totp: { qr_code: string; secret: string } };

const PrivacySecurity = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [settings, setSettings] = useState<AccountSettings>({ is_private: false, profile_locked: false, show_activity: true });
  const [loading, setLoading] = useState(true);
  const [savingPreference, setSavingPreference] = useState(false);
  const [requests, setRequests] = useState<FollowRequest[]>([]);
  const [blockedAccounts, setBlockedAccounts] = useState<BlockedAccount[]>([]);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [verificationCode, setVerificationCode] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);

  const loadAccountSettings = useCallback(async () => {
    if (!user) return;
    const [{ data: profile, error: profileError }, { data: factorData, error: factorError }] = await Promise.all([
      supabase.from("profiles").select("is_private, profile_locked, show_activity").eq("id", user.id).single(),
      supabase.auth.mfa.listFactors(),
    ]);
    if (profileError) throw profileError;
    if (factorError) throw factorError;
    setSettings({ is_private: profile.is_private, profile_locked: profile.profile_locked, show_activity: profile.show_activity });
    const verifiedFactor = factorData.totp.find((factor) => factor.status === "verified");
    setFactorId(verifiedFactor?.id ?? null);
  }, [user]);

  const loadSocialSettings = useCallback(async () => {
    if (!user) return;
    const [{ data: followRows, error: followError }, { data: blockRows, error: blockError }] = await Promise.all([
      supabase.from("follow_requests").select("requester_id").eq("target_id", user.id),
      supabase.from("blocked_users").select("blocked_id").eq("blocker_id", user.id),
    ]);
    if (followError) throw followError;
    if (blockError) throw blockError;
    const requesterIds = (followRows ?? []).map((row) => row.requester_id);
    const blockedIds = (blockRows ?? []).map((row) => row.blocked_id);
    const profileIds = [...new Set([...requesterIds, ...blockedIds])];
    const { data: profileRows, error: profilesError } = profileIds.length
      ? await supabase.from("profiles").select("id, username, avatar_url").in("id", profileIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const profileMap = new Map((profileRows ?? []).map((profile) => [profile.id, profile]));
    setRequests(requesterIds.map((requester_id) => ({ requester_id, profile: profileMap.get(requester_id) ?? null })));
    setBlockedAccounts(blockedIds.map((blocked_id) => ({ blocked_id, profile: profileMap.get(blocked_id) ?? null })));
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/auth");
      return;
    }
    let active = true;
    void Promise.all([loadAccountSettings(), loadSocialSettings()])
      .catch((error: unknown) => {
        console.error("[privacy-settings] Could not load settings", error);
        if (active) toast.error(tr("Could not load privacy settings."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, user, navigate, loadAccountSettings, loadSocialSettings]);

  const updatePreference = async (field: keyof AccountSettings, value: boolean) => {
    if (!user || savingPreference) return;
    const previous = settings;
    setSettings((current) => ({ ...current, [field]: value }));
    setSavingPreference(true);
    const { error } = await supabase.from("profiles").update({ [field]: value }).eq("id", user.id);
    setSavingPreference(false);
    if (error) {
      setSettings(previous);
      console.error("[privacy-settings] Could not save preference", error);
      toast.error(tr("Could not save this setting."));
      return;
    }
    if (field === "is_private") {
      toast.success(value ? tr("Your account is now private") : tr("Your account is now public"));
    } else if (field === "profile_locked") {
      toast.success(value ? tr("Profile lock enabled. Only friends can view your posts and stories.") : tr("Profile lock disabled."));
    } else {
      toast.success(value ? tr("Activity status is visible") : tr("Activity status is hidden"));
    }
  };

  const respondToRequest = async (requesterId: string, accept: boolean) => {
    const { error } = await supabase.rpc("respond_to_follow_request", {
      p_requester_id: requesterId,
      p_accept: accept,
    });
    if (error) {
      console.error("[privacy-settings] Could not respond to follow request", error);
      toast.error(tr("Could not update follow request."));
      return;
    }
    setRequests((current) => current.filter((request) => request.requester_id !== requesterId));
    toast.success(accept ? tr("Follow request approved") : tr("Follow request declined"));
  };

  const unblock = async (targetId: string) => {
    const { error } = await supabase.rpc("unblock_user", { p_target_id: targetId });
    if (error) {
      console.error("[privacy-settings] Could not unblock account", error);
      toast.error(tr("Could not unblock this account."));
      return;
    }
    setBlockedAccounts((current) => current.filter((account) => account.blocked_id !== targetId));
    toast.success(tr("Account unblocked"));
  };

  const beginMfaSetup = async () => {
    setMfaLoading(true);
    try {
      // A setup that was started but never finished would block a new one with the same name.
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const factor of existing?.all ?? []) {
        if (factor.factor_type === "totp" && factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "PIXEL authenticator",
      });
      if (error) throw error;
      setEnrollment(data);
    } catch (error) {
      console.error("[privacy-settings] Could not enroll authenticator", error);
      toast.error(error instanceof Error ? trText(error.message) : tr("Could not start two-factor setup."));
    } finally {
      setMfaLoading(false);
    }
  };

  const verifyMfa = async (event: FormEvent) => {
    event.preventDefault();
    if (!enrollment || verificationCode.trim().length < 6 || mfaLoading) return;
    setMfaLoading(true);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: enrollment.id });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: enrollment.id,
        challengeId: challenge.id,
        code: verificationCode.trim(),
      });
      if (verifyError) throw verifyError;
      setFactorId(enrollment.id);
      setEnrollment(null);
      setVerificationCode("");
      toast.success(tr("Two-factor authentication enabled"));
    } catch (error) {
      console.error("[privacy-settings] Could not verify authenticator", error);
      toast.error(error instanceof Error ? trText(error.message) : tr("The code could not be verified."));
    } finally {
      setMfaLoading(false);
    }
  };

  const disableMfa = async () => {
    if (!factorId || mfaLoading) return;
    setMfaLoading(true);
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    setMfaLoading(false);
    if (error) {
      console.error("[privacy-settings] Could not disable authenticator", error);
      toast.error(trText(error.message));
      return;
    }
    setFactorId(null);
    toast.success(tr("Two-factor authentication disabled"));
  };

  const deactivate = async () => {
    if (!window.confirm(tr("Deactivate your account? People won't see your profile, posts or comments. Messages you've already sent stay in their chats with your name. Open PIXEL and choose Reactivate to come back."))) return;
    try {
      await setDeactivated(true);
      window.location.assign(`${import.meta.env.BASE_URL}home`);
    } catch (error) {
      console.error("[privacy-settings] Could not deactivate", error);
      toast.error(tr("Could not deactivate your account. Try again."));
    }
  };

  if (authLoading || loading) {
    return <div className="flex min-h-screen items-center justify-center"><span className="animate-spin">⏳</span></div>;
  }

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto max-w-lg px-4 py-6">
        <div className="mb-6 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/settings")}><ArrowLeft className="h-5 w-5" /></Button>
          <h1 className="text-2xl font-bold">{tr("Privacy & Security")}</h1>
        </div>

        <div className="space-y-4">
          <h2 className="text-sm font-semibold uppercase text-muted-foreground">{tr("Privacy")}</h2>
          <Card><CardContent className="space-y-5 p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Lock className="h-5 w-5 text-muted-foreground" />
                <div><p className="text-sm font-medium">{tr("Private account")}</p><p className="text-xs text-muted-foreground">{tr("New followers need your approval to see your posts")}</p></div>
              </div>
              <Switch checked={settings.is_private} disabled={savingPreference} onCheckedChange={(value) => void updatePreference("is_private", value)} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Shield className="h-5 w-5 text-muted-foreground" />
                <div><p className="text-sm font-medium">{tr("Profile lock")}</p><p className="text-xs text-muted-foreground">{tr("Only friends can view your posts, stories, and full-size social media")}</p></div>
              </div>
              <Switch checked={settings.profile_locked} disabled={savingPreference} onCheckedChange={(value) => void updatePreference("profile_locked", value)} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {settings.show_activity ? <Eye className="h-5 w-5 text-muted-foreground" /> : <EyeOff className="h-5 w-5 text-muted-foreground" />}
                <div><p className="text-sm font-medium">{tr("Activity status")}</p><p className="text-xs text-muted-foreground">{tr("Show a green dot when you’re active. When off, you don’t see others’ either")}</p></div>
              </div>
              <Switch checked={settings.show_activity} disabled={savingPreference} onCheckedChange={(value) => void updatePreference("show_activity", value)} />
            </div>
            <CallPrivacy />
            <HiddenPosts />
            <RemovedContent />
          </CardContent></Card>

          {settings.is_private && (
            <Card><CardContent className="p-4">
              <h3 className="mb-3 flex items-center gap-2 font-semibold"><UserCheck className="h-4 w-4" /> {tr("Follow requests")}</h3>
              {requests.length ? <div className="space-y-3">
                {requests.map(({ requester_id, profile }) => (
                  <div key={requester_id} className="flex items-center gap-3">
                    <Avatar className="h-9 w-9"><AvatarImage src={profile?.avatar_url ?? undefined} /><AvatarFallback>{profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{profile?.username ?? tr("PIXEL user")}</span>
                    <Button size="sm" onClick={() => void respondToRequest(requester_id, true)}>{tr("Approve")}</Button>
                    <Button size="sm" variant="outline" onClick={() => void respondToRequest(requester_id, false)}>{tr("Decline")}</Button>
                  </div>
                ))}
              </div> : <p className="text-sm text-muted-foreground">{tr("No pending requests.")}</p>}
            </CardContent></Card>
          )}

          <h2 className="mt-6 text-sm font-semibold uppercase text-muted-foreground">{tr("Blocked accounts")}</h2>
          <Card><CardContent className="p-4">
            {blockedAccounts.length ? <div className="space-y-3">
              {blockedAccounts.map(({ blocked_id, profile }) => (
                <div key={blocked_id} className="flex items-center gap-3">
                  <Avatar className="h-9 w-9"><AvatarImage src={profile?.avatar_url ?? undefined} /><AvatarFallback>{profile?.username?.[0]?.toUpperCase() ?? "?"}</AvatarFallback></Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{profile?.username ?? tr("PIXEL user")}</span>
                  <Button size="sm" variant="outline" onClick={() => void unblock(blocked_id)}>{tr("Unblock")}</Button>
                </div>
              ))}
            </div> : <p className="text-sm text-muted-foreground">{tr("You haven’t blocked anyone.")}</p>}
          </CardContent></Card>

          <h2 className="mt-6 text-sm font-semibold uppercase text-muted-foreground">{tr("Security")}</h2>
          <Card><CardContent className="space-y-4 p-4">
            <div className="flex items-center gap-3">
              <Shield className="h-5 w-5 text-muted-foreground" />
              <div><p className="text-sm font-medium">{tr("Two-factor authentication")}</p><p className="text-xs text-muted-foreground">{tr("Use an authenticator app to protect your account")}</p></div>
            </div>
            {factorId ? (
              <Button variant="outline" className="w-full" disabled={mfaLoading} onClick={() => void disableMfa()}>
                {mfaLoading ? tr("Working…") : tr("Turn off two-factor authentication")}
              </Button>
            ) : enrollment ? (
              <form onSubmit={verifyMfa} className="space-y-3">
                <img src={enrollment.totp.qr_code} alt={tr("Scan this QR code with your authenticator app")} className="mx-auto max-h-48 rounded bg-white p-2" />
                <p className="break-all text-center text-xs text-muted-foreground">{tr("Manual key: {secret}", { secret: enrollment.totp.secret })}</p>
                <Input value={verificationCode} onChange={(event) => setVerificationCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder={tr("6-digit authenticator code")} aria-label={tr("Authenticator code")} />
                <Button className="w-full" type="submit" disabled={mfaLoading || verificationCode.trim().length < 6}>{mfaLoading ? tr("Verifying…") : tr("Verify and enable")}</Button>
                <Button className="w-full" type="button" variant="ghost" onClick={() => setEnrollment(null)}>{tr("Cancel setup")}</Button>
              </form>
            ) : (
              <Button variant="outline" className="w-full" disabled={mfaLoading} onClick={() => void beginMfaSetup()}>
                <KeyRound className="me-2 h-4 w-4" /> {mfaLoading ? tr("Starting setup…") : tr("Set up authenticator")}
              </Button>
            )}
            <Button variant="outline" className="w-full" onClick={() => navigate("/reset-password")}>{tr("Change password")}</Button>
          </CardContent></Card>
          <Card><CardContent className="p-4"><Devices /></CardContent></Card>
          <h2 className="mt-6 text-sm font-semibold uppercase text-muted-foreground">{tr("Your account and data")}</h2>
          <Card><CardContent className="space-y-3 p-4">
            <Button variant="outline" className="w-full" onClick={() => void deactivate()}>{tr("Take a break (deactivate)")}</Button>
            <p className="text-xs text-muted-foreground">{tr("Hides your profile, posts and comments until you come back. Nothing is deleted.")}</p>
            <AccountData />
            <p className="text-xs text-muted-foreground">
              {trRich("Read <deleted>what gets deleted</deleted> and our <privacy>Privacy Policy</privacy>.", { deleted: (t) => <Link to="/delete-account" className="underline">{t}</Link>, privacy: (t) => <Link to="/privacy" className="underline">{t}</Link> })}
            </p>
          </CardContent></Card>
          <div className="flex items-start gap-2 rounded-lg border p-3 text-xs text-muted-foreground">
            <UserX className="mt-0.5 h-4 w-4 shrink-0" />
            {tr("Blocking removes both follow relationships and any pending follow requests. A blocked account cannot see your posts or interact with you.")}
          </div>
        </div>
      </main>
      <BottomNav />
    </div>
  );
};

export default PrivacySecurity;
