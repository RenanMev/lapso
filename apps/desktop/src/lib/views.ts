import { keysOf } from "./shortcuts";
import { addDays, at, daysBetween, formatDay, formatDayLong, formatDuration, fromISODate, hasDay, toISODate, type Area, type Item } from "@lapso/core";

export type View = "today" | "inbox" | "upcoming" | "notes";

export const VIEWS: Array<{ id: View; label: string; keys: string }> = (
  [
    ["today", "Hoje"],
    ["inbox", "Inbox"],
    ["upcoming", "Próximos"],
    ["notes", "Notas"],
  ] as const
).map(([id, label]) => ({ id, label, keys: keysOf(`go-${id}`) }));

export interface Section {
  id: string;
  title: string;
  items: Item[];
  collapsible?: boolean;
  revealed?: boolean;
}

export interface Focus {
  item: Item;
  kind: "current" | "next";
  start: Date;
  end: Date;
}

export interface ViewModel {
  focus: Focus | null;
  sections: Section[];
}

/** Duração assumida quando o item não diz. */
export const durationOf = (i: Item) => i.durationMin ?? (i.type === "event" ? 60 : 30);

export function bounds(i: Item): { start: Date; end: Date } | null {
  if (!i.date || !i.time) return null;
  const start = at(i.date, i.time);
  return { start, end: new Date(start.getTime() + durationOf(i) * 60_000) };
}

const isOpen = (i: Item) => i.status === "open";
const sameLocalDay = (iso: string | null, day: string) => !!iso && toISODate(new Date(iso)) === day;
const byTime = (a: Item, b: Item) => (a.time ?? "99").localeCompare(b.time ?? "99");
const newestFirst = (a: Item, b: Item) => b.createdAt.localeCompare(a.createdAt);

/** Item sem conclusão cujo dia ou horário já passou. */
export function isOverdue(i: Item, now: Date): boolean {
  if (i.status !== "open" || !i.date || !hasDay(i)) return false;
  const today = toISODate(now);
  if (i.date < today) return true;
  if (i.date > today || !i.time || i.type === "event") return false;
  return bounds(i)!.end <= now;
}

export function lateText(i: Item, now: Date): string | null {
  if (!isOverdue(i, now)) return null;
  const today = toISODate(now);
  if (i.date === today) return `era às ${i.time}`;
  return `ficou de ${dayName(i.date!, today)}`;
}

/** "amanhã", "terça" ou, fora da semana, "20/12". */
export function dayName(date: string, today: string): string {
  const days = Math.abs(daysBetween(today, date));
  return days > 1 && days < 7 ? formatDayLong(date).split(",")[0]!.toLowerCase() : formatDay(date, today);
}

/** "quinta, 10 dez", com o ano quando não é o atual. */
export function dayText(date: string, today: string): string {
  const year = date.slice(0, 4);
  return formatDayLong(date).toLowerCase().replace(" de ", " ") + (year !== today.slice(0, 4) ? ` ${year}` : "");
}

/** Os sete dias de Próximos. */
export const nextDays = (now: Date) => Array.from({ length: 7 }, (_, i) => toISODate(addDays(now, i + 1)));

/** "Amanhã · sex 11" ou "sáb 12". */
export function dayHeading(date: string, today: string): string {
  const d = fromISODate(date);
  const short = `${d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")} ${d.getDate()}`;
  return daysBetween(today, date) === 1 ? `Amanhã · ${short}` : short;
}

function today(items: Item[], now: Date, revealedId?: string): ViewModel {
  const day = toISODate(now);
  const scheduled = items.filter((i) => isOpen(i) && !i.inInbox && hasDay(i) && i.date && i.date <= day);

  const timedToday = scheduled
    .filter((i) => i.date === day && i.time && !(i.type !== "event" && isOverdue(i, now)))
    .sort(byTime);
  const passedEvents = timedToday.filter((i) => i.type === "event" && bounds(i)!.end <= now);
  const upcomingToday = timedToday.filter((i) => !passedEvents.includes(i));

  let focus: Focus | null = null;
  const current = upcomingToday.find((i) => bounds(i)!.start <= now);
  const next = upcomingToday.find((i) => bounds(i)!.start > now);
  const chosen = current ?? next;
  if (chosen) focus = { item: chosen, kind: current ? "current" : "next", ...bounds(chosen)! };

  const later = upcomingToday.filter((i) => i !== chosen);
  const behind = scheduled.filter((i) => i.date! < day).sort((a, b) => b.date!.localeCompare(a.date!) || byTime(a, b));
  const untimed = scheduled
    .filter((i) => i.date === day && !timedToday.includes(i))
    .sort((a, b) => Number(isOverdue(b, now)) - Number(isOverdue(a, now)) || a.createdAt.localeCompare(b.createdAt));
  const goals = items
    .filter((i) => isOpen(i) && !i.inInbox && i.type === "goal")
    .sort((a, b) => (a.date ?? "9").localeCompare(b.date ?? "9") || a.createdAt.localeCompare(b.createdAt));
  const done = items
    .filter((i) => i.status === "done" && (sameLocalDay(i.completedAt, day) || i.id === revealedId))
    .concat(passedEvents)
    .sort(byTime);

  return {
    focus,
    sections: [
      { id: "later", title: "Mais tarde", items: later },
      { id: "untimed", title: "Sem horário", items: untimed },
      { id: "behind", title: "Ficou pra trás", items: behind },
      { id: "goals", title: "Metas", items: goals },
      { id: "done", title: "Concluídas", items: done, collapsible: true },
    ],
  };
}

function upcoming(items: Item[], now: Date, revealedId?: string): ViewModel {
  const scheduled = items.filter((i) => isOpen(i) && !i.inInbox && hasDay(i));
  const days = nextDays(now);
  const revealedDate = scheduled.find((i) => i.id === revealedId)?.date;
  const weekEnd = toISODate(addDays(now, 7));
  const revealedDay = revealedDate && revealedDate > weekEnd ? revealedDate : null;
  if (revealedDay) days.push(revealedDay);

  const sections: Section[] = [];
  for (const day of days) {
    const list = scheduled.filter((i) => i.date === day).sort(byTime);
    if (list.length) {
      const section: Section = { id: day, title: day, items: list };
      if (day === revealedDay) section.revealed = true;
      sections.push(section);
    }
  }
  return { focus: null, sections };
}

export function pickTarget(item: Item, today: string): { view: View; revealedId?: string } {
  if (item.status === "done") return { view: "today", revealedId: item.id };
  if (item.inInbox) return { view: "inbox" };
  if (item.type === "note") return { view: "notes" };
  if (item.type === "goal") return { view: "today" };
  if (item.date && item.date > today) return { view: "upcoming", revealedId: item.id };
  return { view: "today" };
}

export function buildView(view: View, all: Item[], now: Date, area: Area | null, revealedId?: string): ViewModel {
  const items = area ? all.filter((i) => i.area === area) : all;
  switch (view) {
    case "today":
      return today(items, now, revealedId);
    case "upcoming":
      return upcoming(items, now, revealedId);
    case "inbox":
      return {
        focus: null,
        sections: [{ id: "inbox", title: "", items: items.filter((i) => isOpen(i) && i.inInbox).sort(newestFirst) }],
      };
    case "notes":
      return {
        focus: null,
        sections: [
          {
            id: "notes",
            title: "",
            items: items.filter((i) => isOpen(i) && !i.inInbox && i.type === "note").sort(newestFirst),
          },
        ],
      };
  }
}

/** Ordem de navegação com J/K: foco primeiro, depois cada seção aberta. */
export function navigable(model: ViewModel, collapsed: Set<string>): Item[] {
  const list: Item[] = model.focus ? [model.focus.item] : [];
  for (const s of model.sections) if (!(s.collapsible && collapsed.has(s.id))) list.push(...s.items);
  return list;
}

/** O que falta hoje, na ordem da tela Hoje. */
export function remainingToday(items: Item[], now: Date): Item[] {
  const day = toISODate(now);
  return navigable(today(items, now), new Set(["done"])).filter((i) => hasDay(i) && i.date === day);
}

function minutesText(min: number): string {
  return min < 60 ? `${Math.max(1, min)} min` : formatDuration(min);
}

/** "em 39 min" ou, se já começou, "até 16:00". */
export function focusText({ kind, start, end }: Focus, now: Date): string {
  if (kind === "current") return `até ${end.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  return `em ${minutesText(Math.ceil((start.getTime() - now.getTime()) / 60_000))}`;
}

export function inboxCount(all: Item[]): number {
  return all.filter((i) => isOpen(i) && i.inInbox).length;
}
