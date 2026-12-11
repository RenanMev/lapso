import { fromISODate, type Item } from "@lapso/core";
import { durationOf, nextDays } from "./views";

/** A partir daqui o dia está cheio. */
export const DAY_LIMIT_MIN = 8 * 60;

const on = (items: Item[], date: string) =>
  items.filter((i) => i.status === "open" && !i.inInbox && i.type !== "note" && i.date === date);

export const busyMin = (items: Item[], date: string) => on(items, date).reduce((sum, i) => sum + durationOf(i), 0);

const isWeekend = (date: string) => [0, 6].includes(fromISODate(date).getDay());

export interface Relief {
  item: Item;
  from: string;
  to: string;
}

/** No primeiro dia cheio, uma tarefa que cabe em outro dia da semana. Sem horário vai antes; depois, a mais longa. */
export function relief(items: Item[], now: Date, ignored: ReadonlySet<string>): Relief | null {
  const days = nextDays(now);
  for (const from of days) {
    if (ignored.has(from) || busyMin(items, from) <= DAY_LIMIT_MIN) continue;
    const tasks = on(items, from)
      .filter((i) => i.type === "task")
      .sort((a, b) => Number(!!a.time) - Number(!!b.time) || durationOf(b) - durationOf(a));
    for (const item of tasks) {
      const to = days.find(
        (d) =>
          d > from &&
          busyMin(items, d) + durationOf(item) <= DAY_LIMIT_MIN &&
          !(item.area === "trabalho" && isWeekend(d)),
      );
      if (to) return { item, from, to };
    }
  }
  return null;
}
