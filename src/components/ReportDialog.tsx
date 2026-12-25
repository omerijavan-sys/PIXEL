import { useState, type ReactNode } from "react";
import { Flag, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { REPORT_REASONS, REPORT_TYPES, type ReportType } from "@/lib/reports";
import { tr, trText } from "@/lib/i18n";

export function ReportDialog({ type, id, open, onOpenChange }: { type: ReportType; id: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);

  const submit = async () => {
    if (!user) return void toast.info(tr("Sign in to report this"));
    if (!reason || sending) return;
    setSending(true);
    const { error } = await db.rpc("report_content", { _type: type, _id: id, _reason: reason, _details: details });
    setSending(false);
    if (error) {
      console.error("[report] Could not submit report", error);
      // P0001 is a message written for people by report_content().
      toast.error(error.code === "P0001" ? errMessage(error) : tr("Could not send your report. Try again."));
      return;
    }
    onOpenChange(false);
    setReason("");
    setDetails("");
    toast.success(tr("Thanks. We'll review it, and we won't say who reported it."));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("Report this {type}", { type: trText(REPORT_TYPES[type] as string) })}</DialogTitle>
          <DialogDescription>{tr("We won't tell them it was you.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger aria-label={tr("Report reason")}><SelectValue placeholder={tr("Choose a reason")} /></SelectTrigger>
            <SelectContent>
              {Object.entries(REPORT_REASONS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          {(reason === "child_safety" || reason === "self_harm") && (
            <p role="alert" className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-sm">
              {tr("If someone is in danger right now, call your local emergency number first. In Kenya, call 999 or 112.")}
            </p>
          )}
          <Textarea value={details} onChange={(event) => setDetails(event.target.value)} maxLength={1000} placeholder={tr("Anything else we should know? (optional)")} />
          <Button className="w-full" disabled={!reason || sending} onClick={() => void submit()}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Submit report")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A button that opens the report form. Shows nothing on your own content or when signed out. */
export function ReportButton({ type, id, ownerId, className, children }: {
  type: ReportType;
  id: string;
  ownerId: string | null | undefined;
  className?: string;
  children?: ReactNode;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || user.id === ownerId) return null;
  return (
    <>
      <button type="button" aria-label={tr("Report {type}", { type: trText(REPORT_TYPES[type] as string) })} onClick={() => setOpen(true)}
        className={className ?? "inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"}>
        {children ?? <><Flag className="h-3.5 w-3.5" /> {tr("Report")}</>}
      </button>
      {open && <ReportDialog type={type} id={id} open onOpenChange={setOpen} />}
    </>
  );
}
