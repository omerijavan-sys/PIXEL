import { IS_PLAY } from "@/lib/play";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Mic } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { AuroraOrb } from "@/components/AuroraOrb";
import { voiceAllowance, type Allowance } from "@/lib/aurora/speech";
import { openAuroraVoice, setWakeEnabled, wakeEnabled, wakeSupported } from "@/lib/aurora/wake";
import { requestPermissions } from "@/lib/permissions";
import { tr } from "@/lib/i18n";

/** Aurora's settings: "Hey Aurora" (full PIXEL Android app) and today's voice requests. */
export function AuroraSettings() {
  const [wake, setWake] = useState(wakeEnabled);
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  const supported = wakeSupported();
  useEffect(() => { void voiceAllowance().then(setAllowance); }, []);

  const flip = async (on: boolean) => {
    if (on) {
      const granted = await requestPermissions(["microphone"]).catch(() => ({} as Record<string, string>));
      if (granted.microphone && granted.microphone !== "granted") return;
    }
    setWakeEnabled(on); setWake(on);
  };

  return (
    <section className="mb-6" aria-labelledby="aurora-settings-title">
      <h2 id="aurora-settings-title" className="flex items-center gap-2 px-1 text-base font-semibold"><AuroraOrb size={18} /> {tr("Aurora")}</h2>
      <div className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        <button onClick={() => openAuroraVoice()} className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-accent/10">
          <Mic className="h-4 w-4 text-primary" />
          <span className="flex-1">
            <span className="block text-sm font-medium">{tr("Talk to Aurora")}</span>
            <span className="block text-xs text-muted-foreground">{tr("Play music, have her DJ, open pages, hear a story or ask anything")}</span>
          </span>
        </button>
        {!IS_PLAY && <div className="flex items-center gap-3 px-4 py-3">
          <span className="flex-1">
            <span className="block text-sm font-medium">{tr("\"Hey Aurora\"")}</span>
            <span className="block text-xs text-muted-foreground">
              {supported
                ? tr("Listens for \"Hey Aurora\" only while PIXEL is open on screen, and a green pill shows when it's listening. Nothing is recorded until you say it.")
                : tr("Works in the PIXEL Android app. Here, tap the mic to talk to Aurora.")}
            </span>
          </span>
          <Switch checked={supported && wake} disabled={!supported} onCheckedChange={(v) => void flip(v)} aria-label={tr("\"Hey Aurora\"")} />
        </div>}
        {allowance && allowance.limit !== undefined && (
          <div className="px-4 py-3 text-xs text-muted-foreground">
            {allowance.limit === null
              ? tr("Voice requests today: {used}. The PIXEL team has no daily limit.", { used: String(allowance.used ?? 0) })
              : tr("Voice requests today: {used} of {limit}.", { used: String(allowance.used ?? 0), limit: String(allowance.limit) })}{" "}
            {!IS_PLAY && allowance.limit !== null && (allowance.level ?? 0) < 3 && <Link to="/premium" className="text-primary underline">{tr("Get more with a PIXEL plan")}</Link>}
          </div>
        )}
      </div>
    </section>
  );
}
