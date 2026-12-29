import { listenForNativeSignIn } from "@/lib/social-auth";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { TwoFactorChallenge } from "@/components/TwoFactorChallenge";
import { needsTwoFactorCode } from "@/lib/two-factor";
import { hasSavedSession } from "@/lib/saved-session";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  /** True until we know whether this device is signed in, including while a saved sign-in waits for the connection. */
  loading: boolean;
  /** A saved sign-in is on this device but the server can't be reached to renew it yet. */
  reconnecting: boolean;
  /** Tries again at once to renew a saved sign-in. */
  retry: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  reconnecting: false,
  retry: () => {},
});

const savedLocally = () => hasSavedSession(typeof localStorage === "undefined" ? undefined : localStorage, import.meta.env.VITE_SUPABASE_URL);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
};

// Primegram X's auth has no PIXEL sign-up trigger, so create the PIXEL profile and wallet on first login.
const ensured = new Set<string>();
const ensureProfile = async (userId: string) => {
  if (ensured.has(userId)) return;
  ensured.add(userId);
  const { error } = await supabase.rpc("ensure_profile" as never);
  if (error) ensured.delete(userId);
};

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => { listenForNativeSignIn(); }, []);

  /**
   * Settles the sign-in state. When Supabase reports no session but the saved sign-in is still on
   * this device, it couldn't reach the server to renew it (it removes the saved one when the
   * sign-in is really over), so keep waiting instead of showing the signed-out screens.
   */
  const apply = useCallback((next: Session | null) => {
    if (next) {
      setSession(next);
      setUser(next.user);
      setLoading(false);
      setReconnecting(false);
      if (!needsTwoFactorCode(next)) void ensureProfile(next.user.id);
      return;
    }
    if (savedLocally()) {
      setReconnecting(true);
      setLoading(true);
      return;
    }
    setSession(null);
    setUser(null);
    setLoading(false);
    setReconnecting(false);
  }, []);

  const retry = useCallback(() => {
    void supabase.auth.getSession().then(({ data: { session } }) => apply(session));
  }, [apply]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // A real sign-out clears the saved sign-in first, so apply() then shows the signed-out screens.
      if (event === "SIGNED_OUT") {
        setSession(null);
        setUser(null);
        setLoading(false);
        setReconnecting(false);
        return;
      }
      apply(session);
    });
    retry();
    return () => subscription.unsubscribe();
  }, [apply, retry]);

  // While waiting on the connection, try again every few seconds, when the phone comes back
  // online and when the app comes back to the front.
  useEffect(() => {
    if (!reconnecting) return;
    const timer = setInterval(retry, 6000);
    const onVisible = () => { if (!document.hidden) retry(); };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reconnecting, retry]);

  return (
    <AuthContext.Provider value={{ user, session, loading, reconnecting, retry }}>
      {needsTwoFactorCode(session) ? <TwoFactorChallenge session={session!} /> : children}
    </AuthContext.Provider>
  );
};
