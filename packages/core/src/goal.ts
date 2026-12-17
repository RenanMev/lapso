import { addDays, formatDay, fromISODate, toISODate } from "./dates";
import type { Item } from "./types";

type Goal = Pick<Item, "target" | "period" | "progress" | "progressAt">;

/** A segunda-feira da semana desse dia. */
function monday(date: string): string {
  const d = fromISODate(date);
  return toISODate(addDays(d, -((d.getDay() + 6) % 7)));
}

/** Quanto já foi feito. Numa meta de ritmo, só conta o dia ou a semana de agora. */
export function goalProgress(g: Goal, today: string): number {
  const done = g.progress ?? 0;
  if (!g.period) return done;
  if (!g.progressAt) return 0;
  const same = g.period === "day" ? g.progressAt === today : monday(g.progressAt) === monday(today);
  return same ? done : 0;
}

/** Tem o que contar. Sem alvo, a meta só se conclui. */
export const isCounted = (i: Pick<Item, "type" | "target">): i is { type: "goal"; target: number } => i.type === "goal" && !!i.target;

export const isReached = (g: Goal, today: string): boolean => !!g.target && goalProgress(g, today) >= g.target;

/** "3 de 12 · até 20/12", "1 de 3 esta semana", "todo dia" ou "feito hoje". */
export function goalText(g: Goal & Pick<Item, "date">, today: string): string {
  const done = goalProgress(g, today);
  const within = g.period && (g.period === "day" ? "hoje" : "esta semana");
  let count = g.target && [`${done} de ${g.target}`, within].filter(Boolean).join(" ");
  if (within && g.target === 1) count = done ? `feito ${within}` : g.period === "day" ? "todo dia" : "toda semana";
  return [count, g.date && `até ${formatDay(g.date, today)}`].filter(Boolean).join(" · ");
}
