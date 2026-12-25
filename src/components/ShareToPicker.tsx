import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Link2 } from "lucide-react";
import { rememberedPicks, targetKey, useShareTargets, type ShareTarget } from "@/lib/accounts-center";
import { tr, trText } from "@/lib/i18n";

/** "Also share to" for a new post: this account's and linked accounts' profiles in Primegram X, XORA and Nuron. */
export function ShareToPicker({ disabledReason, onChange }: { disabledReason?: string | null; onChange: (picks: ShareTarget[]) => void }) {
  const targets = useShareTargets();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rememberedPicks()));
  const usable = useMemo(() => targets.filter((t) => !t.blocked), [targets]);

  useEffect(() => {
    onChange(disabledReason ? [] : usable.filter((t) => picked.has(targetKey(t))));
  }, [usable, picked, disabledReason, onChange]);

  if (!targets.length) {
    return (
      <Link to="/accounts" className="flex items-center gap-2 rounded-lg border border-border p-3 text-sm text-primary">
        <Link2 className="h-4 w-4" /> {tr("Link your Primegram X, XORA and Nuron accounts to post there too")}
      </Link>
    );
  }

  const toggle = (t: ShareTarget) => {
    if (t.blocked || disabledReason) return;
    setPicked((current) => {
      const next = new Set(current);
      const key = targetKey(t);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">{tr("Also share to")}</span>
        <Link to="/accounts" className="text-xs text-primary">{tr("Accounts Center")}</Link>
      </div>
      {disabledReason && <p className="text-xs text-muted-foreground">{disabledReason}</p>}
      {targets.map((t) => {
        const on = !disabledReason && !t.blocked && picked.has(targetKey(t));
        return (
          <button key={targetKey(t)} type="button" onClick={() => toggle(t)} disabled={!!t.blocked || !!disabledReason} aria-pressed={on}
            className="flex w-full items-center gap-3 rounded-md p-2 text-start hover:bg-muted disabled:opacity-50">
            {t.avatar ? <img src={t.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
              : <span className="grid h-9 w-9 place-items-center rounded-full bg-muted text-xs font-bold">{(t.name || t.handle || "?").slice(0, 1).toUpperCase()}</span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{t.app_label}{t.handle ? ` · @${t.handle}` : ""}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {t.blocked ? trText(t.blocked) : t.app === "nuron" ? tr("As a 24-hour text status") : t.is_me ? tr("This account") : tr("Linked account")}
              </span>
            </span>
            <span className={`grid h-5 w-5 place-items-center rounded border ${on ? "border-primary bg-primary" : "border-border"}`}>
              {on && <Check className="h-3.5 w-3.5 text-primary-foreground" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
