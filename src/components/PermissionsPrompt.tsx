import { useEffect, useState } from "react";
import { Bell, Camera, Image as ImageIcon, MapPin, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { checkPermissions, isNativeApp, requestPermissions } from "@/lib/permissions";

const SEEN = "pixel-permissions-asked-v1";
const ROWS = [
  { icon: ImageIcon, title: "Photos and videos", why: "Pick media from your gallery to post, and save what you create." },
  { icon: Camera, title: "Camera", why: "Take photos and videos, and go live." },
  { icon: Mic, title: "Microphone", why: "Record sound for videos, reels and calls." },
  { icon: Bell, title: "Notifications", why: "Get told about messages, likes and friend requests." },
  { icon: MapPin, title: "Location", why: "Tag where you are and find people nearby (optional)." },
];

/** On first launch of the Android app, explains what PIXEL needs and asks Android for it. */
export function PermissionsPrompt() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isNativeApp() || localStorage.getItem(SEEN)) return;
    void checkPermissions().then((s) => {
      if (Object.values(s).some((v) => v !== "granted")) setOpen(true);
      else localStorage.setItem(SEEN, "1");
    });
  }, []);

  const allow = async () => {
    setBusy(true);
    await requestPermissions();
    localStorage.setItem(SEEN, "1");
    setBusy(false);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { localStorage.setItem(SEEN, "1"); setOpen(false); } }}>
      <DialogContent className="bg-zinc-950 text-white">
        <DialogHeader><DialogTitle>Allow PIXEL to access</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {ROWS.map(({ icon: Icon, title, why }) => (
            <div key={title} className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary"><Icon className="h-4 w-4" /></span>
              <div><p className="text-sm font-semibold">{title}</p><p className="text-xs text-zinc-400">{why}</p></div>
            </div>
          ))}
        </div>
        <Button onClick={() => void allow()} disabled={busy}>{busy ? "Asking…" : "Allow access"}</Button>
        <button type="button" className="text-center text-sm text-zinc-400" onClick={() => { localStorage.setItem(SEEN, "1"); setOpen(false); }}>Not now</button>
      </DialogContent>
    </Dialog>
  );
}
