import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

/** Premium level from Primegram X (0 none, 1 Standard, 2 Pro, 3 Max, 4 Ultra), counting linked accounts. */
export function useMyLevel() {
  const { user } = useAuth();
  const [level, setLevel] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    if (!user) { setLevel(0); setLoading(false); return; }
    void (async () => {
      const { data } = await supabase.rpc("my_level" as never);
      if (active) { setLevel(typeof data === "number" ? data : 0); setLoading(false); }
    })();
    return () => { active = false; };
  }, [user?.id]);
  return { level, loading };
}
