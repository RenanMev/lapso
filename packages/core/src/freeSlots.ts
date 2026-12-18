import { at, toISODate } from "./dates";
import { hasDay } from "./route";
import type { Item } from "./types";

const DAY_START = "08:00";
const DAY_END = "20:00";
const STEP_MS = 15 * 60_000;

export interface Slot {
  start: Date;
  end: Date;
}

export const durationOf = (i: Item) => i.durationMin ?? (i.type === "event" ? 60 : 30);

export function bounds(i: Item): { start: Date; end: Date } | null {
  if (!i.date || !i.time) return null;
  const start = at(i.date, i.time);
  return { start, end: new Date(start.getTime() + durationOf(i) * 60_000) };
}

export function agenda(items: Item[], now: Date): Item[] {
  const day = toISODate(now);
  return items
    .filter(
      (i) => i.status === "open" && !i.inInbox && hasDay(i) && i.date === day && i.time && bounds(i)!.end > now,
    )
    .sort((a, b) => a.time!.localeCompare(b.time!));
}

export function freeSlots(items: Item[], now: Date, restMin = 0): Slot[] {
  const day = toISODate(now);
  const dayEnd = at(day, DAY_END);
  let cursor = Math.max(at(day, DAY_START).getTime(), Math.ceil(now.getTime() / STEP_MS) * STEP_MS);
  const slots: Slot[] = [];
  const busy = agenda(items, now).map((i) => {
    const { start, end } = bounds(i)!;
    return { start, end: i.type === "event" ? new Date(end.getTime() + restMin * 60_000) : end };
  });
  for (const { start, end } of [...busy, { start: dayEnd, end: dayEnd }]) {
    const slotEnd = Math.min(start.getTime(), dayEnd.getTime());
    if (slotEnd > cursor) slots.push({ start: new Date(cursor), end: new Date(slotEnd) });
    cursor = Math.max(cursor, end.getTime());
  }
  return slots;
}
