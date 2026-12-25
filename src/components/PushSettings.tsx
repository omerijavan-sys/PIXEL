import { useEffect, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { enablePush, getPushStatus, PUSH_CHANGED, pushUnsupportedReason, sendTestPush, turnOffPush, type PushStatus } from "@/lib/push";
import { tr, trText } from "@/lib/i18n";

const errorText = (e: unknown) => (e instanceof Error ? trText(e.message) : tr("Something went wrong. Try again."));

// On/off switch for push notifications on this device. `compact` hides itself
// once push is on, for use as a prompt on the Notifications page.
export function PushSettings({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const read = () => void getPushStatus().then(setStatus).catch(() => setStatus("unsupported"));
    read();
    window.addEventListener(PUSH_CHANGED, read);
    return () => window.removeEventListener(PUSH_CHANGED, read);
  }, []);

  if (status === null) return null;
  if (compact && (status === "on" || status === "unsupported")) return null;

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        await enablePush();
        toast.success(tr("Push notifications are on for this device"));
      } else {
        await turnOffPush();
        toast.success(tr("Push notifications are off for this device"));
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setStatus(await getPushStatus().catch(() => "unsupported" as const));
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const sent = await sendTestPush();
      if (sent > 0) toast.success(tr("Test sent. It should appear in a few seconds."));
      else toast.error(tr("No device received it. Turn notifications off and on again."));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const description =
    status === "unsupported" ? pushUnsupportedReason()
    : status === "denied" ? tr("Notifications are blocked. Allow them for PIXEL in your browser or phone settings.")
    : tr("Get messages, mentions and story replies even when PIXEL is closed.");

  return (
    <Card className="mb-6">
      <CardContent className="p-4">
        <div className="flex items-center gap-4">
          <BellRing className="h-5 w-5 text-muted-foreground shrink-0" />
          <div className="flex-1 min-w-0">
            <label htmlFor="push-toggle" className="text-sm font-medium">{tr("Push notifications")}</label>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={tr("Working")} />
          ) : (
            <Switch
              id="push-toggle"
              checked={status === "on"}
              disabled={status === "unsupported" || status === "denied"}
              onCheckedChange={(on) => void toggle(on)}
            />
          )}
        </div>
        {status === "on" && !compact && (
          <Button variant="outline" size="sm" className="mt-3 w-full" disabled={busy} onClick={() => void test()}>
            {tr("Send a test notification")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
