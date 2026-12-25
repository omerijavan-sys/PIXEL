import { useCallback, useEffect, useState } from "react";
import { db } from "@/lib/db";
import { tr, trText } from "@/lib/i18n";

/**
 * Accounts Center shared by PIXEL, Primegram X, XORA and Nuron (one sign-in system, so one set of links, in the
 * public schema). Linking: one account shows a short code, the person signs in to the other account (any of the apps)
 * and types it there. Cross-posting: after a post is saved the usual way, acct_crosspost() copies it on the server to
 * the ticked apps as each account's own post. The functions live in Primegram X's repository
 * (supabase/migrations/20261225100000_accounts_center.sql).
 */

export type AppKey = "primegram" | "xora" | "pixel" | "nuron";
export const THIS_APP: AppKey = "pixel";
export const APP_LABEL: Record<AppKey, string> = { primegram: "Primegram X", xora: "XORA", pixel: "PIXEL", nuron: "Nuron" };
export const APPS: AppKey[] = ["pixel", "primegram", "xora", "nuron"];

export type AppProfile = { handle: string | null; name: string | null; avatar: string | null } | null;
export type CenterAccount = { user_id: string; is_me: boolean; linked_at: string | null; email_hint: string | null; apps: Record<AppKey, AppProfile> };
export type CenterRecent = { source_app: AppKey; target_app: AppKey; to_me: boolean; status: "posted" | "failed"; created_at: string };
export type Center = { me: string; accounts: CenterAccount[]; recent: CenterRecent[] };
export type ShareTarget = { user_id: string; app: AppKey; app_label: string; is_me: boolean; handle: string | null; name: string | null; avatar: string | null; blocked: string | null };
export type CrosspostResult = { user_id: string; app: AppKey; app_label: string; ok: boolean; id: string | null; error: string | null };
type CodeAnswer = { ok: boolean; error?: string; account?: Pick<CenterAccount, "user_id" | "apps" | "email_hint">; already_linked?: boolean };

const rpc = (fn: string, args?: Record<string, unknown>) => db.schema("public").rpc(fn, args);

export function useAccountsCenter() {
  const [center, setCenter] = useState<Center | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const { data, error: e } = await rpc("acct_center");
    if (e) setError(trText(e.message));
    else { setError(null); setCenter(data as Center); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { center, error, reload };
}

export async function makeLinkCode(): Promise<{ code: string; expires_at: string }> {
  const { data, error } = await rpc("acct_link_code_new", { _app: THIS_APP });
  if (error) throw new Error(trText(error.message));
  return data as { code: string; expires_at: string };
}

const answer = (data: unknown, error: { message: string } | null): CodeAnswer => {
  if (error) return { ok: false, error: trText(error.message) };
  const r = data as CodeAnswer;
  return r.ok ? r : { ...r, error: trText(r.error ?? tr("That code didn't work")) };
};
export const peekLinkCode = async (code: string) => { const { data, error } = await rpc("acct_link_code_peek", { _code: code }); return answer(data, error); };
export const redeemLinkCode = async (code: string) => { const { data, error } = await rpc("acct_link_code_redeem", { _code: code }); return answer(data, error); };

export async function unlinkCenterAccount(otherId: string) {
  const { error } = await rpc("account_unlink", { _other: otherId });
  if (error) throw new Error(trText(error.message));
}

export function useShareTargets(enabled = true) {
  const [targets, setTargets] = useState<ShareTarget[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void rpc("acct_share_targets", { _from_app: THIS_APP }).then(({ data }) => { if (live) setTargets((data ?? []) as ShareTarget[]); });
    return () => { live = false; };
  }, [enabled]);
  return targets;
}

export const targetKey = (t: { user_id: string; app: string }) => `${t.app}:${t.user_id}`;
const PICK_KEY = "pixel-share-to";
export const rememberedPicks = (): string[] => { try { return JSON.parse(localStorage.getItem(PICK_KEY) || "[]"); } catch { return []; } };
export const rememberPicks = (keys: string[]) => { try { localStorage.setItem(PICK_KEY, JSON.stringify(keys)); } catch { /* storage is off */ } };

/** Copies a saved post to the picked places. Never throws. */
export async function crosspost(sourceId: string, picks: { user_id: string; app: AppKey }[]): Promise<CrosspostResult[]> {
  if (!picks.length) return [];
  const { data, error } = await rpc("acct_crosspost", { _source_app: THIS_APP, _source_id: sourceId, _targets: picks.map(({ user_id, app }) => ({ user_id, app })) });
  if (error) return picks.map((p) => ({ ...p, app_label: APP_LABEL[p.app], ok: false, id: null, error: error.message }));
  return (data ?? []) as CrosspostResult[];
}

export function crosspostSummary(results: CrosspostResult[]): { ok: string | null; failed: string | null } {
  const done = [...new Set(results.filter((r) => r.ok).map((r) => r.app_label))];
  const bad = results.filter((r) => !r.ok).map((r) => `${r.app_label}: ${trText(r.error ?? "")}`);
  return {
    ok: done.length ? tr("Also posted to {places}", { places: done.join(", ") }) : null,
    failed: bad.length ? tr("Not shared to {places}", { places: bad.join("; ") }) : null,
  };
}
