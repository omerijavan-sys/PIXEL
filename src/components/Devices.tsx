import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { restorePush } from "@/lib/push";
import { dateLocale, tr } from "@/lib/i18n";

interface Device { id: string; device: string; signed_in_at: string; last_active: string; is_current: boolean }

/** Where this login is signed in, with a way to sign other devices out. */
export function Devices() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc("my_devices");
    if (error) console.error("[devices] Could not load devices", error);
    setFailed(!!error);
    if (!error) setDevices((data ?? []) as Device[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const signOut = async (device?: Device) => {
    if (busy || !window.confirm(device ? tr("Sign out {device}?", { device: device.device }) : tr("Sign out every other device?"))) return;
    setBusy(true);
    const { error } = await db.rpc("sign_out_device", { _session_id: device?.id ?? null });
    if (error) {
      console.error("[devices] Could not sign out", error);
      toast.error(tr("Could not sign out. Try again."));
    } else {
      toast.success(device ? tr("{device} is signed out", { device: device.device }) : tr("Other devices are signed out"));
      await restorePush().catch((cause: unknown) => console.error("[devices] Could not restore notifications", cause));
    }
    await load();
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <MonitorSmartphone className="h-5 w-5 text-muted-foreground" />
        <div>
          <p className="text-sm font-medium">{tr("Where you're signed in")}</p>
          <p className="text-xs text-muted-foreground">{tr("Includes Primegram X, which uses the same login. We notify you about each new sign-in.")}</p>
        </div>
      </div>
      {failed && <p className="text-sm text-muted-foreground">{tr("Could not load your devices.")} <button type="button" className="underline" onClick={() => void load()}>{tr("Try again")}</button></p>}
      {devices?.map((device) => (
        <div key={device.id} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm">{device.device}</p>
            <p className="text-xs text-muted-foreground">
              {device.is_current ? tr("This device · signed in {value}", { value: new Date(device.signed_in_at).toLocaleDateString(dateLocale) }) : tr("Active {formatDistanceToNow} · signed in {value}", { formatDistanceToNow: formatDistanceToNow(new Date(device.last_active), { addSuffix: true }), value: new Date(device.signed_in_at).toLocaleDateString(dateLocale) })}
            </p>
          </div>
          {!device.is_current && <Button size="sm" variant="outline" disabled={busy} aria-label={tr("Sign out {device}", { device: device.device })} onClick={() => void signOut(device)}>{tr("Sign out")}</Button>}
        </div>
      ))}
      {devices && devices.length > 1 && <Button variant="outline" className="w-full" disabled={busy} onClick={() => void signOut()}>{tr("Sign out all other devices")}</Button>}
      <p className="text-xs text-muted-foreground">{tr("A device you sign out can keep working for up to an hour. If you don't recognise one, change your password too.")}</p>
    </div>
  );
}
