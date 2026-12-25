import { useState } from "react";
import { Check, ChevronDown, Languages, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { language, setLanguage, tr } from "@/lib/i18n";
import { closestLanguage, LANGUAGES } from "@/lib/languages";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Yours first, then English and Swahili, then the rest by their English names; those with only the main buttons go last. */
const phone = typeof navigator === "undefined" ? "en" : closestLanguage(navigator.language ?? "en");
const first = [...new Set([language, phone, "en", "sw"])];
const codes = [...first, ...Object.keys(LANGUAGES).filter((code) => !first.includes(code)).sort((a, b) => Number(!!LANGUAGES[a].partial) - Number(!!LANGUAGES[b].partial) || LANGUAGES[a].english.localeCompare(LANGUAGES[b].english))];

/** Every language, with a search that knows its own name and its English one. */
function LanguageDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const wanted = plain(query.trim());
  const found = codes.filter((code) => !wanted || [LANGUAGES[code].name, LANGUAGES[code].english, code].some((name) => plain(name).includes(wanted)));
  const choose = async (code: string) => {
    if (loading) return;
    if (code === language) return onClose();
    setLoading(code);
    try { await setLanguage(code); } catch (error) {
      console.error("[language] Could not download", error);
      toast.error(tr("Couldn't download that language. Check your connection and try again."));
      setLoading(null);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[80dvh] max-w-md flex-col gap-3 p-0 pt-5">
        <DialogHeader className="px-5">
          <DialogTitle>Language · Lugha</DialogTitle>
          <DialogDescription>{tr("For PIXEL on this device. What people write stays in their own words.")}</DialogDescription>
        </DialogHeader>
        <div className="relative mx-5">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Search languages")} aria-label={tr("Search languages")} className="ps-9" />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {found.map((code) => (
            <li key={code}>
              <button type="button" disabled={!!loading} aria-current={code === language || undefined} onClick={() => void choose(code)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start hover:bg-muted disabled:opacity-60">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium"><bdi lang={code}>{LANGUAGES[code].name}</bdi></span>
                  {(LANGUAGES[code].partial || LANGUAGES[code].name !== LANGUAGES[code].english) && (
                    <span className="block truncate text-xs text-muted-foreground"><bdi lang="en">{LANGUAGES[code].english}</bdi>{LANGUAGES[code].partial && ` · ${tr("Main buttons only")}`}</span>
                  )}
                </span>
                {loading === code ? <Loader2 className="h-4 w-4 animate-spin" /> : code === language && <Check className="h-5 w-5 text-primary" />}
              </button>
            </li>
          ))}
          {!found.length && <li className="p-6 text-center text-sm text-muted-foreground">{tr("No language like that")}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** In Settings. Named in English and Swahili too, so people who can't read the current language still find it. */
export function LanguageChoice() {
  const [open, setOpen] = useState(false);
  return (
    <section className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <Languages className="h-6 w-6 shrink-0 text-primary" />
      <div className="min-w-[60%] flex-1">
        <h2 className="text-sm font-medium">Language · Lugha</h2>
        <p className="text-xs text-muted-foreground">
          {tr("For PIXEL on this device. What people write stays in their own words.")}
          {language !== "en" && language !== "sw" && <> {LANGUAGES[language].partial ? tr("Only the main buttons so far; the rest is in English.") : tr("Translated by computer, so some words may be off.")}</>}
        </p>
      </div>
      <Button variant="outline" aria-label={`Language · Lugha: ${LANGUAGES[language].name}`} onClick={() => setOpen(true)} className="w-full justify-between sm:w-44">
        <span className="truncate">{LANGUAGES[language].name}</span><ChevronDown className="h-4 w-4 opacity-60" />
      </Button>
      {open && <LanguageDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Before signing in. */
export function LanguageLinks({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div role="group" aria-label="Language · Lugha" className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm ${className}`}>
      {first.map((code) => (
        <button key={code} type="button" lang={code} aria-pressed={code === language}
          onClick={() => { if (code !== language) setLanguage(code).catch(() => toast.error(tr("Couldn't download that language. Check your connection and try again."))); }}
          className={code === language ? "font-semibold text-foreground" : "text-muted-foreground underline-offset-4 hover:underline"}>{LANGUAGES[code].name}</button>
      ))}
      <button type="button" onClick={() => setOpen(true)} aria-label={tr("More languages")} className="flex items-center gap-1 text-muted-foreground hover:text-foreground"><Languages className="h-4 w-4" /><ChevronDown className="h-3 w-3" /></button>
      {open && <LanguageDialog onClose={() => setOpen(false)} />}
    </div>
  );
}
