import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

/** Level of the member's own PIXEL plan: 0 none, 1 Spark, 2 Nova, 3 Eclipse. */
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
