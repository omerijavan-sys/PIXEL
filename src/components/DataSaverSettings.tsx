import { Gauge } from "lucide-react";
import { type AutoLoad, type LiteSettings, setLiteSettings, useLiteSettings } from "@/lib/lite";
import { tr } from "@/lib/i18n";

const CHOICES: { value: AutoLoad; label: string }[] = [
  { value: "never", label: tr("Tap to load") },
  { value: "wifi", label: tr("On Wi-Fi") },
  { value: "always", label: tr("Always") },
];

const ROWS: { key: keyof LiteSettings; label: string; description: string }[] = [
  { key: "videos", label: tr("Videos and Reels"), description: tr("When videos start downloading and playing by themselves") },
  { key: "photos", label: tr("Photos in posts"), description: tr("When photos in the feed load by themselves") },
];

/** PIXEL Lite's Data saver: choose what loads without a tap. Only shown in Lite. */
export function DataSaverSettings() {
  const settings = useLiteSettings();
  return (
    <section className="mb-6" aria-labelledby="data-saver-title">
      <h2 id="data-saver-title" className="flex items-center gap-2 px-1 text-base font-semibold"><Gauge className="h-4 w-4" /> {tr("Data saver")}</h2>
      <p className="mb-2 px-1 text-xs text-muted-foreground">{tr("PIXEL Lite downloads less. Photos you send and post are made smaller, and videos wait for a tap.")}</p>
      <div className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {ROWS.map((row) => (
          <div key={row.key} className="px-4 py-3">
            <p className="text-sm font-medium">{row.label}</p>
            <p className="mb-2 text-xs text-muted-foreground">{row.description}</p>
            <div role="radiogroup" aria-label={row.label} className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {CHOICES.map((choice) => {
                const on = settings[row.key] === choice.value;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setLiteSettings({ [row.key]: choice.value })}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium ${on ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                  >
                    {choice.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
