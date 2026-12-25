import { tr } from "@/lib/i18n";
/** Shown for the moment a page's code is still downloading. */
export function PageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label={tr("Loading")}>
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-primary" />
    </div>
  );
}
