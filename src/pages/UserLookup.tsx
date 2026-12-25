import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { PageLayout, Empty } from "@/components/PageLayout";
import { tr } from "@/lib/i18n";

/** Resolves an @username mention to the person's profile. */
export default function UserLookup() {
  const { username = "" } = useParams();
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void supabase.from("profiles").select("id").ilike("username", decodeURIComponent(username)).maybeSingle()
      .then(({ data }) => setId(data?.id ?? null));
  }, [username]);
  if (id) return <Navigate to={`/profile/${id}`} replace />;
  return <PageLayout title={`@${decodeURIComponent(username)}`}>{id === null ? <Empty>{tr("No one is using that username.")}</Empty> : <Empty>{tr("Looking…")}</Empty>}</PageLayout>;
}
