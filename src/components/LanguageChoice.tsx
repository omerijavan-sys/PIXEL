import { Languages } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LANGUAGES, language, setLanguage, tr, type Language } from "@/lib/i18n";

const names = Object.entries(LANGUAGES) as [Language, string][];

/** In Settings. Both languages are named, so people who can't read the current one still find it. */
export function LanguageChoice() {
  return (
    <section className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <Languages className="h-6 w-6 shrink-0 text-primary" />
      <div className="min-w-[60%] flex-1">
        <h2 className="text-sm font-medium">Language · Lugha</h2>
        <p className="text-xs text-muted-foreground">{tr("For PIXEL on this device. What people write stays in their own words.")}</p>
      </div>
      <Select value={language} onValueChange={(next) => next !== language && setLanguage(next as Language)}>
        <SelectTrigger aria-label="Language · Lugha" className="w-full sm:w-36"><SelectValue /></SelectTrigger>
        <SelectContent>{names.map(([code, name]) => <SelectItem key={code} value={code}>{name}</SelectItem>)}</SelectContent>
      </Select>
    </section>
  );
}

/** Before signing in. */
export function LanguageLinks({ className = "" }: { className?: string }) {
  return (
    <div role="group" aria-label="Language · Lugha" className={`flex justify-center gap-4 text-sm ${className}`}>
      {names.map(([code, name]) => (
        <button key={code} type="button" lang={code} aria-pressed={code === language} onClick={() => code !== language && setLanguage(code)}
          className={code === language ? "font-semibold text-foreground" : "text-muted-foreground underline-offset-4 hover:underline"}>{name}</button>
      ))}
    </div>
  );
}
