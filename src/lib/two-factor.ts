import type { Session } from "@supabase/supabase-js";

/** "aal2" once the authenticator code has been entered in this session. */
function sessionLevel(accessToken: string): string | null {
  try {
    const payload = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(payload)) as { aal?: string }).aal ?? null;
  } catch {
    return null;
  }
}

/** Ids of the authenticator apps set up on this account. */
export const authenticatorIds = (session: Pick<Session, "user"> | null): string[] =>
  (session?.user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified").map((f) => f.id);

/** True when the password was accepted but the authenticator code is still owed. */
export const needsTwoFactorCode = (session: Pick<Session, "user" | "access_token"> | null): boolean =>
  authenticatorIds(session).length > 0 && sessionLevel(session!.access_token) !== "aal2";
