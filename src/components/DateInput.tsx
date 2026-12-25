import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Input } from "@/components/ui/input";
import { tr } from "@/lib/i18n";
import { fromParts, inRange, toParts, type DateParts } from "@/lib/dates";

type Props = {
  /** "YYYY-MM-DD", or "" when nothing valid is entered. */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  label?: string;
  required?: boolean;
  id?: string;
};

/**
 * A date that can be typed as day, month and year, or picked from the calendar.
 * Typing is quicker on small phones and for dates far back, where scrolling a calendar is slow and error-prone.
 */
export function DateInput({ value, onChange, min, max, label = tr("Date"), required, id = "date" }: Props) {
  const [parts, setParts] = useState<DateParts>(() => toParts(value));
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  // Keep the boxes in step when the date changes from outside (calendar, loaded data, reset).
  useEffect(() => {
    if (value && value !== fromParts(parts)) setParts(toParts(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const update = (next: DateParts) => {
    setParts(next);
    const iso = fromParts(next);
    onChange(iso && inRange(iso, min, max) ? iso : "");
  };

  const typed = (key: keyof DateParts, size: number, nextBox?: React.RefObject<HTMLInputElement>) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const digits = event.target.value.replace(/\D/g, "").slice(0, size);
      update({ ...parts, [key]: digits });
      if (digits.length === size) nextBox?.current?.focus();
    };

  const complete = parts.day && parts.month && parts.year.length === 4;
  const iso = fromParts(parts);
  const problem = !complete ? "" : !iso ? tr("That date doesn't exist.") : !inRange(iso, min, max) ? tr("That date is outside the allowed range.") : "";

  const openCalendar = () => {
    const picker = pickerRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    try { picker?.showPicker?.(); } catch { /* older browsers open it on tap instead */ }
  };

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex items-end gap-2">
        <label className="w-16 space-y-1 text-xs text-muted-foreground">
          <span>{tr("Day")}</span>
          <Input id={`${id}-day`} inputMode="numeric" autoComplete="bday-day" placeholder={tr("DD")} maxLength={2} required={required}
            value={parts.day} onChange={typed("day", 2, monthRef)} aria-invalid={Boolean(problem)} />
        </label>
        <label className="w-16 space-y-1 text-xs text-muted-foreground">
          <span>{tr("Month")}</span>
          <Input id={`${id}-month`} ref={monthRef} inputMode="numeric" autoComplete="bday-month" placeholder={tr("MM")} maxLength={2} required={required}
            value={parts.month} onChange={typed("month", 2, yearRef)} aria-invalid={Boolean(problem)} />
        </label>
        <label className="w-24 space-y-1 text-xs text-muted-foreground">
          <span>{tr("Year")}</span>
          <Input id={`${id}-year`} ref={yearRef} inputMode="numeric" autoComplete="bday-year" placeholder={tr("YYYY")} maxLength={4} required={required}
            value={parts.year} onChange={typed("year", 4)} aria-invalid={Boolean(problem)} />
        </label>
        <span className="relative ml-auto inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-input">
          <CalendarDays className="h-5 w-5" aria-hidden />
          {/* The real calendar sits over the icon, so a tap opens it even where showPicker() isn't supported. */}
          <input ref={pickerRef} type="date" aria-label={tr("Pick from calendar")} min={min} max={max} tabIndex={-1}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            value={iso && inRange(iso, min, max) ? iso : ""} onClick={openCalendar}
            onChange={(event) => update(toParts(event.target.value))} />
        </span>
      </div>
      {problem && <p className="text-xs text-destructive" role="alert">{problem}</p>}
    </fieldset>
  );
}
