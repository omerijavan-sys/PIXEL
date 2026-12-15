import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { Tables } from "@/integrations/supabase/types";

type Report = Tables<"content_reports">;
type Profile = Pick<Tables<"profiles">, "id" | "username">;
type ReportWithProfiles = Report & { target: Profile | null };
type ReportStatus = "pending" | "reviewing" | "resolved" | "dismissed";

const AdminReports = () => {
  const { user, loading: authLoading } = useAuth();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<ReportWithProfiles[]>([]);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    const { data: reportRows, error: reportsError } = await supabase
      .from("content_reports")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (reportsError) throw reportsError;
    const targetIds = [...new Set((reportRows ?? []).map((report) => report.target_user_id))];
    const { data: profileRows, error: profilesError } = targetIds.length
      ? await supabase.from("profiles").select("id, username").in("id", targetIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const profileMap = new Map((profileRows ?? []).map((profile) => [profile.id, profile]));
    setReports((reportRows ?? []).map((report) => ({
      ...report,
      target: profileMap.get(report.target_user_id) ?? null,
    })));
  }, []);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      if (authLoading) return;
      if (!user) {
        setAuthorized(false);
        setLoading(false);
        return;
      }
      try {
        const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin", { _user_id: user.id });
        if (adminError) throw adminError;
        if (!isAdmin) {
          if (active) setAuthorized(false);
          return;
        }
        if (active) setAuthorized(true);
        await loadReports();
      } catch (error) {
        console.error("[admin-reports] Could not load moderation queue", error);
        if (active) toast.error("Could not load reports.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void initialize();
    return () => { active = false; };
  }, [loadReports, authLoading, user]);

  const updateStatus = async (report: ReportWithProfiles, status: ReportStatus) => {
    setUpdatingId(report.id);
    const { error } = await supabase.from("content_reports").update({ status }).eq("id", report.id);
    setUpdatingId(null);
    if (error) {
      console.error("[admin-reports] Could not update report status", error);
      toast.error("Could not update report status.");
      return;
    }
    setReports((current) => current.map((item) => item.id === report.id ? { ...item, status } : item));
  };

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-3xl px-4 py-6">
        <div className="mb-6 flex items-center gap-3">
          <Button asChild size="icon" variant="ghost"><Link to="/settings" aria-label="Back to settings"><ArrowLeft className="h-5 w-5" /></Link></Button>
          <div>
            <h1 className="text-2xl font-bold">Content reports</h1>
            <p className="text-sm text-muted-foreground">Review user-submitted reports.</p>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
        ) : !authorized ? (
          <Card className="p-8 text-center">
            <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p className="font-medium">Admin access required</p>
            <p className="mt-1 text-sm text-muted-foreground">This moderation queue is only available to PIXEL administrators.</p>
          </Card>
        ) : reports.length === 0 ? (
          <Card className="p-8 text-center text-muted-foreground">No reports to review.</Card>
        ) : (
          <div className="space-y-3">
            {reports.map((report) => (
              <Card key={report.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{report.reason} · @{report.target?.username ?? "deleted account"}</p>
                    <p className="text-xs text-muted-foreground">{new Date(report.created_at).toLocaleString()}</p>
                  </div>
                  <Select
                    value={report.status}
                    disabled={updatingId === report.id}
                    onValueChange={(value) => void updateStatus(report, value as ReportStatus)}
                  >
                    <SelectTrigger className="w-36" aria-label="Report status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="reviewing">Reviewing</SelectItem>
                      <SelectItem value="resolved">Resolved</SelectItem>
                      <SelectItem value="dismissed">Dismissed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {report.details && <p className="whitespace-pre-wrap text-sm">{report.details}</p>}
                <p className="text-xs text-muted-foreground">
                  Reporter ID: {report.reporter_id}{report.post_id ? ` · Post ID: ${report.post_id}` : ""}
                </p>
              </Card>
            ))}
          </div>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default AdminReports;
