/** Ações sobre itens. Toda ação guarda o estado anterior para o Ctrl+Z. */
import { addDays, toISODate, type Item } from "@lapso/core";
import { notifyChanged, writeItem } from "./db";

interface Snapshot {
  label: string;
  items: Item[];
}

const undoStack: Snapshot[] = [];
const MAX_UNDO = 50;

async function mutate(label: string, items: Item[], change: (i: Item) => Partial<Item>): Promise<string> {
  undoStack.push({ label, items: items.map((i) => ({ ...i })) });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  const now = new Date().toISOString();
  for (const i of items) await writeItem({ ...i, ...change(i), updatedAt: now });
  await notifyChanged();
  return label;
}

const today = () => toISODate(new Date());
const tomorrow = () => toISODate(addDays(new Date(), 1));

export const toggleDone = (i: Item) =>
  i.status === "done"
    ? mutate("Reaberto", [i], () => ({ status: "open", completedAt: null }))
    : mutate("Concluído", [i], () => ({ status: "done", completedAt: new Date().toISOString() }));

export const deferToTomorrow = (i: Item) =>
  mutate("Adiado pra amanhã", [i], () => ({ date: tomorrow(), inInbox: false, userEdited: true }));

export const bringToToday = (i: Item) =>
  mutate("Trazido pra hoje", [i], () => ({ date: today(), inInbox: false, userEdited: true }));

/** Aceitar a sugestão do Inbox. Tarefa sem data vira de hoje: nada fica sem data. */
export const acceptSuggestion = (i: Item) =>
  mutate("Sugestão aceita", [i], (x) => ({
    inInbox: false,
    date: x.date ?? (x.type === "note" ? null : today()),
    userEdited: true,
  }));

export const discard = (i: Item) => mutate("Descartado", [i], () => ({ status: "discarded" }));

export const rename = (i: Item, title: string) =>
  mutate("Título editado", [i], () => ({ title: title.trim() || i.title, userEdited: true }));

export async function undo(): Promise<string | null> {
  const snap = undoStack.pop();
  if (!snap) return null;
  for (const i of snap.items) await writeItem(i);
  await notifyChanged();
  return snap.label;
}
