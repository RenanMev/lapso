import { addDays, daysBetween, formatDay, formatDayLong, startOfDay, toHHMM, toISODate, type Item } from "@lapso/core";
import { freeSlots } from "./plan";
import { durationOf } from "./views";

const MAX = 4;
const SATURDAY = 6;
const MONDAY = 1;

export interface Suggestion {
  label: string;
  date: string | null;
  time: string | null;
}

/** Por que o item está no Inbox. */
export const reason = (item: Item) => (item.date === null && item.type !== "note" ? "sem data" : "incerto");

/** O horário do item nesse dia, se ainda não passou. */
export function timeOn(item: Item, date: string, now: Date): string | null {
  return item.time && (date > toISODate(now) || item.time > toHHMM(now)) ? item.time : null;
}

function label(date: string, time: string | null, today: string): string {
  const days = daysBetween(today, date);
  const day = days > 1 && days < 7 ? formatDayLong(date).split(",")[0]! : formatDay(date, today);
  return [day[0]!.toUpperCase() + day.slice(1), time].filter(Boolean).join(", ");
}

function firstFree(item: Item, items: Item[], now: Date): { date: string; time: string } | null {
  for (let i = 0; i < 7; i++) {
    const from = i ? startOfDay(addDays(now, i)) : now;
    const slot = freeSlots(items, from).find((s) => s.end.getTime() - s.start.getTime() >= durationOf(item) * 60_000);
    if (slot) return { date: toISODate(from), time: toHHMM(slot.start) };
  }
  return null;
}

/** O próximo sábado ou, se ele já está perto, a segunda. */
function weekend(now: Date): string {
  const saturday = (SATURDAY - now.getDay() + 7) % 7;
  const monday = (MONDAY - now.getDay() + 7) % 7;
  return toISODate(addDays(now, saturday > 1 ? saturday : monday));
}

/** Até quatro saídas para o item, da mais provável à menos. Tudo local, sem IA. */
export function suggestions(item: Item, items: Item[], now: Date): Suggestion[] {
  if (item.type === "note") return [{ label: "Guardar em Notas", date: item.date, time: item.time }];

  const today = toISODate(now);
  const tomorrow = toISODate(addDays(now, 1));
  const on = (date: string) => ({ date, time: timeOn(item, date, now) });

  const first =
    item.date && item.date >= today
      ? on(item.date)
      : item.time
        ? on(timeOn(item, today, now) ? today : tomorrow)
        : firstFree(item, items, now);

  const options = [first, on(today), on(tomorrow), on(weekend(now))].filter((o) => o !== null);
  return options
    .filter((o, i) => options.findIndex((x) => x.date === o.date && x.time === o.time) === i)
    .slice(0, MAX)
    .map((o) => ({ ...o, label: label(o.date, o.time, today) }));
}
