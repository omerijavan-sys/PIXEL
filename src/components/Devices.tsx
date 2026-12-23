import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { restorePush } from "@/lib/push";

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
    if (busy || !window.confirm(device ? `Sign out ${device.device}?` : "Sign out every other device?")) return;
    setBusy(true);
    const { error } = await db.rpc("sign_out_device", { _session_id: device?.id ?? null });
    if (error) {
      console.error("[devices] Could not sign out", error);
      toast.error("Could not sign out. Try again.");
    } else {
      toast.success(device ? `${device.device} is signed out` : "Other devices are signed out");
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
          <p className="text-sm font-medium">Where you're signed in</p>
          <p className="text-xs text-muted-foreground">Includes Primegram X, which uses the same login. We notify you about each new sign-in.</p>
        </div>
      </div>
      {failed && <p className="text-sm text-muted-foreground">Could not load your devices. <button type="button" className="underline" onClick={() => void load()}>Try again</button></p>}
      {devices?.map((device) => (
        <div key={device.id} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm">{device.device}</p>
            <p className="text-xs text-muted-foreground">
              {device.is_current ? "This device" : `Active ${formatDistanceToNow(new Date(device.last_active), { addSuffix: true })}`} · signed in {new Date(device.signed_in_at).toLocaleDateString()}
            </p>
          </div>
          {!device.is_current && <Button size="sm" variant="outline" disabled={busy} aria-label={`Sign out ${device.device}`} onClick={() => void signOut(device)}>Sign out</Button>}
        </div>
      ))}
      {devices && devices.length > 1 && <Button variant="outline" className="w-full" disabled={busy} onClick={() => void signOut()}>Sign out all other devices</Button>}
      <p className="text-xs text-muted-foreground">A device you sign out can keep working for up to an hour. If you don't recognise one, change your password too.</p>
    </div>
  );
}
