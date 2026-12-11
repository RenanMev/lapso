import { at, toHHMM, toISODate, type Item } from "@lapso/core";
import { bounds, buildView, durationOf } from "./views";

const DAY_START = "08:00";
const DAY_END = "20:00";
const STEP_MS = 15 * 60_000;
/** Respiro depois de cada evento, ao planejar. */
const REST_MIN = 15;
const SUGGESTED = 3;

export interface Slot {
  start: Date;
  end: Date;
}

/** Quando a pessoa quer fazer a tarefa: num horário livre, numa situação ou depois de um evento. */
export interface When {
  moment: string | null;
  afterId: string | null;
}

export interface Placed extends When {
  item: Item;
  /** Onde foi encaixada. */
  start: string;
  /** Vazio quando vale o momento, que não tem hora. */
  time: string | null;
  min: number;
}

export const WHENEVER: When = { moment: null, afterId: null };
const LUNCH: When = { moment: "depois do almoço", afterId: null };
const LUNCH_END = "13:00";

export interface DayPlan {
  placed: Placed[];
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

/** Tarefa já feita, com o tempo que levou. */
export type DoneTask = Pick<Item, "title" | "durationMin" | "spentSec">;

export interface Usual {
  min: number;
  /** Veio de mais de uma vez, e não de uma duração que a pessoa guardou. */
  measured: boolean;
}

const titleKey = (title: string) =>
  title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

const toFive = (sec: number) => Math.max(5, Math.round(sec / 300) * 5);

/** Quanto cada tarefa costuma levar, pelo título. `done` vem da mais recente para a mais antiga. */
export function usualDurations(done: DoneTask[]): Map<string, Usual> {
  const usual = new Map<string, Usual>();
  const byTitle = new Map<string, DoneTask[]>();
  for (const task of done) {
    const key = titleKey(task.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), task]);
  }
  for (const [key, all] of byTitle) {
    const last = all.slice(0, 3);
    // No fim do foco, a pessoa guardou o tempo que levou: vale o que ela disse.
    const kept = last[0]!.durationMin === toFive(last[0]!.spentSec) ? last[0]!.durationMin : null;
    if (kept !== null) usual.set(key, { min: kept, measured: false });
    else if (last.length > 1) {
      usual.set(key, { min: toFive(last.reduce((sum, t) => sum + t.spentSec, 0) / last.length), measured: true });
    }
  }
  return usual;
}

export const usualOf = (i: Item, usual: ReadonlyMap<string, Usual>) =>
  i.durationMin === null ? usual.get(titleKey(i.title)) : undefined;

export const minutesOf = (i: Item, usual: ReadonlyMap<string, Usual>) => usualOf(i, usual)?.min ?? durationOf(i);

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

export function plannable(items: Item[], now: Date): Item[] {
  return buildView("today", items, now, null)
    .sections.filter((s) => s.id === "untimed" || s.id === "behind")
    .flatMap((s) => s.items)
    .filter((i) => i.type !== "event");
}

const todayEvents = (items: Item[], now: Date) => agenda(items, now).filter((i) => i.type === "event");

/** As escolhas de "quando" para uma tarefa. */
export function whens(item: Item, items: Item[], now: Date): When[] {
  const after = todayEvents(items, now).map((e) => ({ moment: `depois de ${e.title}`, afterId: e.id }));
  const own = item.moment && ![LUNCH, ...after].some((w) => w.moment === item.moment);
  return [WHENEVER, ...after, LUNCH, ...(own ? [{ moment: item.moment, afterId: null }] : [])];
}

/** A escolha que já vem marcada: a que o item traz. */
export const ownWhen = (item: Item, items: Item[], now: Date): When =>
  whens(item, items, now).find((w) => w.moment === item.moment) ?? WHENEVER;

export function planDay(
  items: Item[],
  chosen: Item[],
  now: Date,
  usual: ReadonlyMap<string, Usual> = new Map(),
  when: (i: Item) => When = (i) => ownWhen(i, items, now),
): DayPlan {
  const slots = freeSlots(items, now, REST_MIN).map((s) => ({ start: s.start.getTime(), end: s.end.getTime() }));
  const plan: DayPlan = {
    placed: [],
    unfit: [],
    usedMin: 0,
    freeMin: slots.reduce((sum, s) => sum + (s.end - s.start) / 60_000, 0),
  };
  // Quem tem hora para começar escolhe o lugar primeiro.
  const earliest = (item: Item): number => {
    const { moment, afterId } = when(item);
    const event = afterId && items.find((i) => i.id === afterId);
    if (event) return bounds(event)!.end.getTime();
    return moment === LUNCH.moment ? at(toISODate(now), LUNCH_END).getTime() : 0;
  };
  for (const item of [...chosen].sort((a, b) => Number(earliest(b) > 0) - Number(earliest(a) > 0))) {
    const min = minutesOf(item, usual);
    const begin = (s: { start: number }) => Math.max(s.start, earliest(item));
    const slot = slots.find((s) => s.end - begin(s) >= min * 60_000);
    if (!slot) {
      plan.unfit.push(item);
      continue;
    }
    const start = begin(slot);
    const { moment, afterId } = when(item);
    const time = toHHMM(new Date(start));
    plan.placed.push({ item, start: time, time: moment && !afterId ? null : time, min, moment, afterId });
    plan.usedMin += min;
    const rest = { start: start + min * 60_000, end: slot.end };
    slot.end = start;
    slots.splice(slots.indexOf(slot) + 1, 0, rest);
  }
  return plan;
}

/** As primeiras tarefas da lista que cabem juntas no dia. */
export function suggest(items: Item[], now: Date, usual: ReadonlyMap<string, Usual>): Item[] {
  const chosen: Item[] = [];
  for (const task of plannable(items, now)) {
    if (chosen.length === SUGGESTED) break;
    if (!planDay(items, [...chosen, task], now, usual).unfit.length) chosen.push(task);
  }
  return chosen;
}
