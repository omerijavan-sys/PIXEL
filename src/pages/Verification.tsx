import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type VerificationRequest = Tables<"pixel_verification_requests">;
type RequestCategory = "creator" | "public_figure" | "business";
type RequestStatus = "pending" | "approved" | "denied";
type AdminRequest = VerificationRequest & { username: string };

const Verification = () => {
  const { user, loading: authLoading } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);
  const [verified, setVerified] = useState(false);
  const [requests, setRequests] = useState<VerificationRequest[]>([]);
  const [adminRequests, setAdminRequests] = useState<AdminRequest[]>([]);
  const [category, setCategory] = useState<RequestCategory>("creator");
  const [reason, setReason] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadOwnStatus = useCallback(async () => {
    if (!user) return;
    const [{ data: profile, error: profileError }, { data: rows, error: requestError }] = await Promise.all([
      supabase.from("profiles").select("pixel_verified").eq("id", user.id).single(),
      supabase.from("pixel_verification_requests").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
    ]);
    if (profileError) throw profileError;
    if (requestError) throw requestError;
    setVerified(profile.pixel_verified);
    setRequests(rows ?? []);
  }, [user]);

  const loadAdminRequests = useCallback(async () => {
    const { data: rows, error } = await supabase.from("pixel_verification_requests")
      .select("*").eq("status", "pending").order("created_at", { ascending: true });
    if (error) throw error;
    const ids = [...new Set((rows ?? []).map((row) => row.user_id))];
    const { data: profiles, error: profileError } = ids.length
      ? await supabase.from("profiles").select("id, username").in("id", ids)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
    setAdminRequests((rows ?? []).map((row) => ({ ...row, username: usernames.get(row.user_id) ?? "deleted account" })));
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    const load = async () => {
      try {
        const { data, error } = await supabase.rpc("is_admin", { _user_id: user.id });
        if (error) throw error;
        if (!active) return;
        setIsAdmin(data);
        await loadOwnStatus();
        if (data) await loadAdminRequests();
      } catch (error) {
        console.error("[verification] Could not load verification status", error);
        toast.error("Could not load verification details.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [authLoading, user, loadOwnStatus, loadAdminRequests]);

  const submitRequest = async () => {
    if (!user || reason.trim().length < 30 || submitting) return;
    setSubmitting(true);
    try {
      const { error } = await supabase.from("pixel_verification_requests").insert({
        user_id: user.id,
        category,
        reason: reason.trim(),
      });
      if (error) throw error;
      setReason("");
      toast.success("PIXEL verification request submitted.");
      await loadOwnStatus();
    } catch (error) {
      console.error("[verification] Could not submit request", error);
      toast.error("Could not submit your request. Check if you already have a pending request.");
    } finally {
      setSubmitting(false);
    }
  };

  const reviewRequest = async (request: AdminRequest, status: Exclude<RequestStatus, "pending">) => {
    const { error } = await supabase.rpc("review_pixel_verification", {
      p_request_id: request.id,
      p_status: status,
      p_review_note: reviewNote.trim(),
    });
    if (error) {
      console.error("[verification] Could not review request", error);
      toast.error("Could not review this request.");
      return;
    }
    setReviewNote("");
    toast.success(status === "approved" ? "PIXEL verification approved." : "Request denied.");
    await Promise.all([loadAdminRequests(), loadOwnStatus()]);
  };

  const hasPending = requests.some((request) => request.status === "pending");

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-2xl space-y-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">PIXEL Verified</h1>
          <p className="mt-1 text-sm text-muted-foreground">A PIXEL-issued account authenticity badge. This is separate from Meta Verified and does not indicate Meta verification.</p>
        </div>
        {loading ? <Card className="p-6 text-center text-muted-foreground">Loading verification status…</Card> : <>
          <Card className="space-y-3 p-5">
            <div className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary" />About PIXEL verification</div>
            <p className="text-sm text-muted-foreground">PIXEL administrators review requests for authenticity and public interest. Do not submit government ID or sensitive personal information in this form. PIXEL verification is not a paid subscription.</p>
            {verified && <p className="flex items-center gap-2 font-medium"><BadgeCheck className="h-5 w-5 text-primary" />Your account is PIXEL Verified.</p>}
          </Card>

          {!verified && <Card className="space-y-4 p-5">
            <h2 className="font-semibold">Request verification</h2>
            <Select value={category} onValueChange={(value) => setCategory(value as RequestCategory)} disabled={hasPending}>
              <SelectTrigger aria-label="Account category"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="creator">Creator</SelectItem>
                <SelectItem value="public_figure">Public figure</SelectItem>
                <SelectItem value="business">Business</SelectItem>
              </SelectContent>
            </Select>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} disabled={hasPending} placeholder="Explain why your account should be verified. Include public links or context; do not include sensitive identity documents." />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">{reason.trim().length}/1000 characters (minimum 30)</span>
              <Button disabled={hasPending || reason.trim().length < 30 || submitting} onClick={() => void submitRequest()}>
                {hasPending ? "Request pending" : submitting ? "Submitting…" : "Submit request"}
              </Button>
            </div>
            {requests.filter((request) => request.status === "denied").slice(0, 1).map((request) => (
              <p key={request.id} className="text-sm text-muted-foreground">
                Your latest request was not approved.{request.review_note ? ` Review note: ${request.review_note}` : ""}
              </p>
            ))}
          </Card>}

          {requests.length > 0 && <Card className="space-y-3 p-5">
            <h2 className="font-semibold">Your request history</h2>
            {requests.map((request) => <div key={request.id} className="flex items-center justify-between border-t border-border pt-3 text-sm">
              <span>{request.category.replace("_", " ")} · {new Date(request.created_at).toLocaleDateString()}</span>
              <span className="capitalize">{request.status}</span>
            </div>)}
          </Card>}

          {isAdmin && <section className="space-y-3 border-t border-border pt-5">
            <h2 className="text-xl font-semibold">Pending review</h2>
            {adminRequests.length === 0 ? <Card className="p-5 text-sm text-muted-foreground">No pending verification requests.</Card> : adminRequests.map((request) => (
              <Card key={request.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/profile/${request.user_id}`} className="font-semibold hover:underline">@{request.username}</Link>
                  <span className="text-sm capitalize text-muted-foreground">{request.category.replace("_", " ")}</span>
                </div>
                <p className="whitespace-pre-wrap text-sm">{request.reason}</p>
                <Textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} placeholder="Optional review note to the applicant" />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => void reviewRequest(request, "denied")}>Deny</Button>
                  <Button onClick={() => void reviewRequest(request, "approved")}>Approve</Button>
                </div>
              </Card>
            ))}
          </section>}
        </>}
      </main>
      <BottomNav />
    </div>
  );
};

export default Verification;
