import { at, toHHMM, toISODate, type Item } from "@lapso/core";
import { bounds, buildView, durationOf } from "./views";

const DAY_START = "08:00";
const DAY_END = "20:00";
const STEP_MS = 15 * 60_000;

export interface Slot {
  start: Date;
  end: Date;
}

export interface DayPlan {
  placed: Array<{ item: Item; time: string }>;
  unfit: Item[];
  usedMin: number;
  freeMin: number;
}

export function agenda(items: Item[], now: Date): Item[] {
  const day = toISODate(now);
  return items
    .filter(
      (i) => i.status === "open" && !i.inInbox && i.type !== "note" && i.date === day && i.time && bounds(i)!.end > now,
    )
    .sort((a, b) => a.time!.localeCompare(b.time!));
}

export function freeSlots(items: Item[], now: Date): Slot[] {
  const day = toISODate(now);
  const dayEnd = at(day, DAY_END);
  let cursor = Math.max(at(day, DAY_START).getTime(), Math.ceil(now.getTime() / STEP_MS) * STEP_MS);
  const slots: Slot[] = [];
  for (const { start, end } of [...agenda(items, now).map((i) => bounds(i)!), { start: dayEnd, end: dayEnd }]) {
    const slotEnd = Math.min(start.getTime(), dayEnd.getTime());
    if (slotEnd > cursor) slots.push({ start: new Date(cursor), end: new Date(slotEnd) });
    cursor = Math.max(cursor, end.getTime());
  }
  return slots;
}

export function plannable(items: Item[], now: Date): Item[] {
  return buildView("today", items, now, null)
    .sections.filter((s) => s.id === "untimed" || s.id === "behind")
    .flatMap((s) => s.items)
    .filter((i) => i.type !== "event");
}

export function planDay(items: Item[], chosen: Item[], now: Date): DayPlan {
  const slots = freeSlots(items, now).map((s) => ({ start: s.start.getTime(), end: s.end.getTime() }));
  const plan: DayPlan = {
    placed: [],
    unfit: [],
    usedMin: 0,
    freeMin: slots.reduce((sum, s) => sum + (s.end - s.start) / 60_000, 0),
  };
  for (const item of chosen) {
    const min = durationOf(item);
    const slot = slots.find((s) => s.end - s.start >= min * 60_000);
    if (!slot) {
      plan.unfit.push(item);
      continue;
    }
    plan.placed.push({ item, time: toHHMM(new Date(slot.start)) });
    plan.usedMin += min;
    slot.start += min * 60_000;
  }
  return plan;
}
