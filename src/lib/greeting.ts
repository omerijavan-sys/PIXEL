import { dayPart, type DayPart } from "@/lib/listening";
import { tr } from "@/lib/i18n";

export const greetingFor = (part: DayPart) => ({
  morning: tr("Good morning"), afternoon: tr("Good afternoon"), evening: tr("Good evening"), night: tr("Good night"),
})[part];

/** "Good morning" and so on, by the phone's clock. */
export const greeting = (date = new Date()) => greetingFor(dayPart(date));
