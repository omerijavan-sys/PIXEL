import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { canSuggestPush, enablePush, PUSH_CHANGED } from "@/lib/push";
import { tr, trText } from "@/lib/i18n";

const LATER_KEY = "pixel-push-later";
const LATER_MS = 14 * 24 * 60 * 60 * 1000;

/** On Home, for people who were never asked about notifications here. "Not now" hides it for two weeks. */
export function PushNudge() {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => {
      if (Date.now() - Number(localStorage.getItem(LATER_KEY)) < LATER_MS) return setShow(false);
      void canSuggestPush().catch(() => false).then((can) => { if (active) setShow(can); });
    };
    check();
    window.addEventListener(PUSH_CHANGED, check);
    return () => { active = false; window.removeEventListener(PUSH_CHANGED, check); };
  }, []);

  if (!show) return null;

  const later = () => {
    localStorage.setItem(LATER_KEY, String(Date.now()));
    setShow(false);
  };
  const turnOn = async () => {
    setBusy(true);
    try {
      await enablePush();
      toast.success(tr("Push notifications are on for this device"));
    } catch (error) {
      toast.error(error instanceof Error ? trText(error.message) : tr("Something went wrong. Try again."));
    }
    setShow(await canSuggestPush().catch(() => false));
    setBusy(false);
  };

  return (
    <section className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{tr("Don't miss messages and calls")}</h2>
          <p className="text-sm text-zinc-400">{tr("Turn on notifications to hear about them even when PIXEL is closed.")}</p>
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={later}>{tr("Not now")}</Button>
        <Button size="sm" disabled={busy} onClick={() => void turnOn()}>{tr("Turn on")}</Button>
      </div>
    </section>
  );
}
