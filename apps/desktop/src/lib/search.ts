import { daysBetween, formatDay, formatDayLong, normalize, toISODate, type Item } from "@lapso/core";

export const SEARCH_FILTERS = [
  { id: "all", label: "Tudo" },
  { id: "open", label: "Abertos" },
  { id: "done", label: "Concluídos" },
  { id: "notes", label: "Notas" },
] as const;
export type SearchFilter = (typeof SEARCH_FILTERS)[number]["id"];

export interface Entry {
  item: Item;
  title: string;
  text: string;
}

/** Deixa os textos prontos para comparar, uma vez só: a busca roda a cada tecla. */
export const searchIndex = (items: Item[]): Entry[] =>
  items.map((item) => {
    const title = normalize(item.title);
    return { item, title, text: `${title} ${normalize(item.raw)} ${normalize(item.body ?? "")}` };
  });

const passes = (i: Item, filter: SearchFilter, discarded: boolean) => {
  if (i.status === "discarded") return filter === "done" && discarded;
  if (filter === "open") return i.status === "open";
  if (filter === "done") return i.status === "done";
  return filter === "all" || i.type === "note";
};

const ORDER = { open: 0, done: 1, discarded: 2 };

/** Todas as palavras, em qualquer ordem e sem acento. Abertos primeiro; depois, o título que começa igual. */
export function search(index: Entry[], query: string, filter: SearchFilter, discarded = false): Item[] {
  const q = normalize(query.trim());
  const words = q.split(/\s+/);
  const rank = (e: Entry) => (e.title.startsWith(q) ? 0 : words.every((w) => e.title.includes(w)) ? 1 : 2);
  const last = (i: Item) => i.completedAt ?? i.updatedAt;
  return index
    .filter((e) => passes(e.item, filter, discarded) && words.every((w) => e.text.includes(w)))
    .map((e) => ({ item: e.item, rank: rank(e) }))
    .sort(
      (a, b) =>
        ORDER[a.item.status] - ORDER[b.item.status] ||
        a.rank - b.rank ||
        (a.item.status === "open"
          ? (a.item.date ?? "9").localeCompare(b.item.date ?? "9") || (a.item.time ?? "99").localeCompare(b.item.time ?? "99")
          : last(b.item).localeCompare(last(a.item))),
    )
    .map((r) => r.item);
}

/** "2 dez". */
export const dayAndMonth = (date: string) => formatDayLong(date).split(", ")[1]!.replace(" de ", " ");

/** "hoje 19:00", "concluída 2 dez" ou "Inbox". */
export function resultWhen(i: Item, today: string): string {
  if (i.status === "open") {
    if (i.inInbox) return "Inbox";
    return i.date ? [formatDay(i.date, today), i.time ?? i.moment].filter(Boolean).join(" ") : "";
  }
  const done = i.status === "done";
  const word = (done ? "concluíd" : "descartad") + (["task", "note", "goal"].includes(i.type) ? "a" : "o");
  const day = toISODate(new Date((done && i.completedAt) || i.updatedAt));
  const near = Math.abs(daysBetween(day, today)) <= 1;
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
  return `${word} ${near ? formatDay(day, today) : dayAndMonth(day) + year}`;
}

