import { listenForNativeSignIn } from "@/lib/social-auth";
import { createContext, useContext, useEffect, useState } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { TwoFactorChallenge } from "@/components/TwoFactorChallenge";
import { needsTwoFactorCode } from "@/lib/two-factor";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
});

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

  useEffect(() => { listenForNativeSignIn(); }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        setLoading(false);
        if (session?.user && !needsTwoFactorCode(session)) void ensureProfile(session.user.id);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
      if (session?.user && !needsTwoFactorCode(session)) void ensureProfile(session.user.id);
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <AuthContext.Provider value={{ user, session, loading }}>
      {needsTwoFactorCode(session) ? <TwoFactorChallenge session={session!} /> : children}
    </AuthContext.Provider>
  );
};
