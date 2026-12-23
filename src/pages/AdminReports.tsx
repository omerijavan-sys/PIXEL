import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { db, errMessage } from "@/lib/db";
import { mediaStorage } from "@/lib/media-storage";
import type { MediaBucket } from "@/lib/media-location";
import { reasonLabel, typeLabel } from "@/lib/reports";

interface Report {
  id: string;
  content_type: string;
  reason: string;
  details: string;
  snapshot: string | null;
  status: string;
  created_at: string;
  target_user_id: string;
  target_username: string | null;
  target_suspended: boolean;
  reporter_username: string | null;
  times_reported: number;
  can_remove: boolean;
}
interface Appeal { id: string; user_id: string; username: string | null; message: string; created_at: string; about: string; suspended_until: string | null }

const SUSPENSIONS = [
  { label: "1 day", days: 1 }, { label: "7 days", days: 7 }, { label: "30 days", days: 30 }, { label: "Until lifted", days: null },
];

/** The copy kept with a report: its text, plus the photo or video hidden until the admin asks for it. */
function Snapshot({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  const url = text.match(/https?:\/\/\S+\/(?:posts|reels)\/\S+$/)?.[0];
  const words = (url ? text.slice(0, -url.length) : text).replace(/\[(image|video|voice|gif)\]$/, "").trim();
  const bucket = url?.includes("/reels/") ? "reels" : "posts";
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-3 text-sm">
      {words && <p className="whitespace-pre-wrap break-words">{words}</p>}
      {url && (!shown
        ? <Button size="sm" variant="outline" onClick={() => setShown(true)}>Show photo or video</Button>
        : /\.(mp4|webm|mov|m4v|ogg|mp3|m4a)$/i.test(url)
          ? <ProtectedVideo src={url} bucket={bucket} controls className="max-h-80 rounded" />
          : <ProtectedImage src={url} bucket={bucket} alt="Reported" className="max-h-80 rounded" />)}
      {!words && !url && <p className="text-muted-foreground">No text</p>}
    </div>
  );
}

/** Takes the files of removed content offline. Anything that fails stays listed, so the next visit tries again. */
async function clearRemovedFiles() {
  const { data, error } = await db.rpc("files_to_remove");
  if (error) throw error;
  for (const file of (data ?? []) as { bucket: MediaBucket; path: string }[]) {
    const { error: removeError } = await mediaStorage.from(file.bucket).remove([file.path]);
    if (removeError) throw removeError;
    const { error: doneError } = await db.rpc("file_removed", { _bucket: file.bucket, _path: file.path });
    if (doneError) throw doneError;
  }
}

const Person = ({ id, username }: { id: string; username: string | null }) =>
  username ? <Link to={`/profile/${id}`} className="hover:underline">@{username}</Link> : <>deleted account</>;

const AdminReports = () => {
  const { user, loading: authLoading } = useAuth();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Report[]>([]);
  const [history, setHistory] = useState<Report[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const results = await Promise.all([
      db.rpc("moderation_reports", { _open: true }), db.rpc("moderation_reports", { _open: false }), db.rpc("moderation_open_appeals"),
    ]);
    const failed = results.find((result) => result.error);
    if (failed) throw failed.error;
    setOpen((results[0].data ?? []) as Report[]);
    setHistory((results[1].data ?? []) as Report[]);
    setAppeals((results[2].data ?? []) as Appeal[]);
    void clearRemovedFiles().catch((error: unknown) => {
      console.error("[admin-reports] Could not take files offline", error);
      toast.error("Some removed photos or videos are still online. Open this page again to retry.");
    });
  }, []);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      if (authLoading) return;
      try {
        if (!user) return;
        const { data: isAdmin, error } = await supabase.rpc("is_admin", { _user_id: user.id });
        if (error) throw error;
        if (!isAdmin) return;
        if (active) setAuthorized(true);
        await load();
      } catch (error) {
        console.error("[admin-reports] Could not load moderation queue", error);
        if (active) toast.error("Could not load reports.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void initialize();
    return () => { active = false; };
  }, [load, authLoading, user]);

  const run = async (name: string, args: Record<string, unknown>, done: string, question?: string) => {
    if (busy || (question && !window.confirm(question))) return;
    setBusy(true);
    try {
      const { error } = await db.rpc(name, args);
      if (error) throw error;
      toast.success(done);
      await load();
    } catch (error) {
      console.error(`[admin-reports] ${name} failed`, error);
      toast.error(errMessage(error, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const reportCard = (report: Report, actions: ReactNode) => (
    <Card key={report.id} className="space-y-3 p-4">
      <div>
        <p className="font-semibold">{reasonLabel(report.reason)}</p>
        <p className="text-sm text-muted-foreground">
          <span className="capitalize">{typeLabel(report.content_type)}</span> by <Person id={report.target_user_id} username={report.target_username} />
          {report.target_suspended && <span className="text-destructive"> · suspended</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          Reported by {report.reporter_username ? `@${report.reporter_username}` : "a deleted account"}
          {report.times_reported > 1 && ` and ${report.times_reported - 1} more`} · {new Date(report.created_at).toLocaleString()}
        </p>
      </div>
      {report.snapshot && <Snapshot text={report.snapshot} />}
      {report.details && <p className="whitespace-pre-wrap text-sm">“{report.details}”</p>}
      {actions}
    </Card>
  );
  const empty = (text: string) => <Card className="p-8 text-center text-muted-foreground">{text}</Card>;
  const liftButton = (report: Report) => report.target_suspended && (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("lift_suspension", { _user_id: report.target_user_id }, "Suspension lifted")}>Lift suspension</Button>
  );

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-3xl px-4 py-6">
        <div className="mb-6 flex items-center gap-3">
          <Button asChild size="icon" variant="ghost"><Link to="/settings" aria-label="Back to settings"><ArrowLeft className="h-5 w-5" /></Link></Button>
          <div>
            <h1 className="text-2xl font-bold">Moderation</h1>
            <p className="text-sm text-muted-foreground">Review reports and appeals against the <Link to="/community-rules" className="underline">Community Rules</Link>.</p>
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
        ) : (
          <Tabs defaultValue="open">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="open">Reports ({open.length})</TabsTrigger>
              <TabsTrigger value="appeals">Appeals ({appeals.length})</TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
            </TabsList>
            <TabsContent value="open" className="mt-4 space-y-3">
              {open.length === 0 && empty("No reports to review.")}
              {open.map((report) => reportCard(report, (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run("moderate_report", { _report_id: report.id, _action: "dismiss" }, "Report dismissed")}>Keep it, dismiss</Button>
                  {report.can_remove && (
                    <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run("moderate_report", { _report_id: report.id, _action: "remove" }, "Removed",
                      `Permanently remove this ${typeLabel(report.content_type)}? Its author will be told.`)}>Remove {typeLabel(report.content_type)}</Button>
                  )}
                  <select aria-label="Suspend for" value="" disabled={busy} className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    onChange={(event) => {
                      const choice = SUSPENSIONS[Number(event.target.value)];
                      void run("moderate_report", { _report_id: report.id, _action: "suspend", _days: choice.days }, "Account suspended",
                        `Suspend @${report.target_username ?? "this person"} (${choice.label.toLowerCase()})? This closes the report and leaves the ${typeLabel(report.content_type)} in place but hidden while they're suspended.`);
                    }}>
                    <option value="" disabled>Suspend person…</option>
                    {SUSPENSIONS.map((choice, index) => <option key={choice.label} value={index}>{choice.label}</option>)}
                  </select>
                  {liftButton(report)}
                </div>
              )))}
            </TabsContent>
            <TabsContent value="appeals" className="mt-4 space-y-3">
              {appeals.length === 0 && empty("No appeals to review.")}
              {appeals.map((appeal) => (
                <Card key={appeal.id} className="space-y-3 p-4">
                  <div>
                    <p className="font-semibold"><Person id={appeal.user_id} username={appeal.username} /></p>
                    <p className="text-sm text-muted-foreground">
                      {appeal.about === "age" ? "Says they entered the wrong date of birth" : `Suspended for: ${reasonLabel(appeal.about)}`} · {new Date(appeal.created_at).toLocaleString()}
                    </p>
                  </div>
                  <p className="whitespace-pre-wrap text-sm">{appeal.message}</p>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy} onClick={() => void run("review_appeal", { _appeal_id: appeal.id, _accept: true }, "Appeal accepted")}>
                      {appeal.about === "age" ? "Let them enter it again" : "Lift suspension"}
                    </Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run("review_appeal", { _appeal_id: appeal.id, _accept: false }, "Appeal declined")}>Decline</Button>
                  </div>
                </Card>
              ))}
            </TabsContent>
            <TabsContent value="history" className="mt-4 space-y-3">
              {history.length === 0 && empty("Nothing reviewed yet.")}
              {history.map((report) => reportCard(report, (
                <div className="flex items-center gap-3 text-sm"><span className="capitalize text-muted-foreground">{report.status}</span>{liftButton(report)}</div>
              )))}
            </TabsContent>
          </Tabs>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default AdminReports;
