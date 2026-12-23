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
      toast.info("Sign in on the website to download your data.");
      await Browser.open({ url: shareUrl("/delete-account") });
      return;
    }
    setBusy("download");
    try {
      await downloadMyData();
      toast.success("Your data has been downloaded");
    } catch (error) {
      console.error("[account] Could not export data", error);
      toast.error("Could not download your data. Try again.");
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
      toast.error(`Your account was not deleted: ${errMessage(error, "something went wrong")}. Try again.`);
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <Button variant="outline" className="w-full" disabled={busy !== null} onClick={() => void download()}>
        <Download className="mr-2 h-4 w-4" /> {busy === "download" ? "Preparing…" : "Download my data"}
      </Button>
      <Button variant="destructive" className="w-full" disabled={busy !== null} onClick={() => { setTyped(""); setConfirming(true); }}>
        <Trash2 className="mr-2 h-4 w-4" /> Delete my account
      </Button>
      <AlertDialog open={confirming} onOpenChange={(open) => { if (busy !== "delete") setConfirming(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your PIXEL account?</AlertDialogTitle>
            <AlertDialogDescription>
              Your profile, posts, messages, photos and videos will be deleted now. This can't be undone. Your login keeps working on Primegram X.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="block space-y-2 text-sm">
            <span>Type <strong>DELETE</strong> to confirm</span>
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoCapitalize="characters" autoComplete="off" disabled={busy === "delete"} />
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "delete"}>Keep my account</AlertDialogCancel>
            <Button variant="destructive" disabled={typed.trim().toUpperCase() !== "DELETE" || busy === "delete"} onClick={() => void remove()}>
              {busy === "delete" ? "Deleting…" : "Delete forever"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
