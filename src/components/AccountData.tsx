import { useState } from "react";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { Download, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { deleteMyAccount, downloadMyData } from "@/lib/account";
import { shareUrl } from "@/lib/app-url";
import { errMessage } from "@/lib/db";
import { tr, trRich } from "@/lib/i18n";

/** Buttons to download everything PIXEL holds about the signed-in person, and to delete it. */
export function AccountData() {
  const { user } = useAuth();
  const [busy, setBusy] = useState<"download" | "delete" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  if (!user) return null;

  const download = async () => {
    // The Android app's web view can't save files, so that happens in the browser.
    if (Capacitor.isNativePlatform()) {
      toast.info(tr("Sign in on the website to download your data."));
      await Browser.open({ url: shareUrl("/delete-account") });
      return;
    }
    setBusy("download");
    try {
      await downloadMyData();
      toast.success(tr("Your data has been downloaded"));
    } catch (error) {
      console.error("[account] Could not export data", error);
      toast.error(tr("Could not download your data. Try again."));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("delete");
    try {
      await deleteMyAccount(user.id);
      window.location.assign(`${import.meta.env.BASE_URL}auth`);
    } catch (error) {
      console.error("[account] Could not delete account", error);
      toast.error(tr("Your account was not deleted: {errMessage}. Try again.", { errMessage: errMessage(error, "something went wrong") }));
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <Button variant="outline" className="w-full" disabled={busy !== null} onClick={() => void download()}>
        <Download className="me-2 h-4 w-4" /> {busy === "download" ? tr("Preparing…") : tr("Download my data")}
      </Button>
      <Button variant="destructive" className="w-full" disabled={busy !== null} onClick={() => { setTyped(""); setConfirming(true); }}>
        <Trash2 className="me-2 h-4 w-4" /> {tr("Delete my account")}
      </Button>
      <AlertDialog open={confirming} onOpenChange={(open) => { if (busy !== "delete") setConfirming(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Delete your PIXEL account?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Your profile, posts, messages, photos and videos will be deleted now. This can't be undone. Your login keeps working on Primegram X.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="block space-y-2 text-sm">
            <span>{trRich("Type <b>DELETE</b> to confirm", { b: (t) => <strong>{t}</strong> })}</span>
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoCapitalize="characters" autoComplete="off" disabled={busy === "delete"} />
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "delete"}>{tr("Keep my account")}</AlertDialogCancel>
            <Button variant="destructive" disabled={typed.trim().toUpperCase() !== "DELETE" || busy === "delete"} onClick={() => void remove()}>
              {busy === "delete" ? tr("Deleting…") : tr("Delete forever")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
