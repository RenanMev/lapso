/** Ações sobre itens. Toda ação guarda o estado anterior para o Ctrl+Z. */
import { TYPE_LABEL, addDays, formatDuration, toHHMM, toISODate, type Area, type Item, type ItemType } from "@lapso/core";
import { loadByIds, saveCapture, writeItem } from "./db";
import type { Change } from "./agent";
import type { DayPlan } from "./plan";
import { durationOf } from "./views";

interface Snapshot {
  label: string;
  items: Item[];
}

const undoStack: Snapshot[] = [];
/** O que foi desfeito, para o Ctrl+Shift+Z. Uma ação nova esvazia. */
const redoStack: Snapshot[] = [];
const MAX_UNDO = 50;

function record(snap: Snapshot) {
  undoStack.push(snap);
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0;
}

/** O item não existe mais com esse id: a IA refinou a captura enquanto ele estava na tela. */
export class ItemGoneError extends Error {
  constructor() {
    super("Esse item foi atualizado pela IA. Selecione-o de novo.");
  }
}

async function writeAll(items: Item[]): Promise<void> {
  for (const i of items) if (!(await writeItem({ ...i, userEdited: true }))) throw new ItemGoneError();
}

/** Só entra no histórico o que foi gravado de fato. */
async function mutate(label: string, items: Item[], change: (i: Item) => Partial<Item>): Promise<string> {
  const before = items.map((i) => ({ ...i }));
  const now = new Date().toISOString();
  const written: Item[] = [];
  try {
    for (const i of before) {
      const next = change(i);
      // Quem muda o dia ou a hora de uma tarefa solta ela do evento que vinha antes.
      const free = i.afterId && ("date" in next || "time" in next) ? { afterId: null, moment: null } : {};
      await writeAll([{ ...i, ...free, ...next, updatedAt: now }]);
      written.push(i);
    }
  } finally {
    if (written.length) record({ label, items: written });
  }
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

export const snooze = (i: Item) => {
  const at = new Date(Date.now() + 15 * 60_000);
  return mutate("Adiado 15 min", [i], () => ({ date: toISODate(at), time: toHHMM(at), leadMin: null, inInbox: false }));
};

export const deferTo = (date: string) => (i: Item) =>
  mutate("Adiado", [i], () => ({ date, inInbox: false, userEdited: true }));

export const bringToToday = (i: Item) =>
  mutate("Trazido pra hoje", [i], (x) => ({
    date: today(),
    time: x.time && x.time > toHHMM(new Date()) ? x.time : null,
    inInbox: false,
    userEdited: true,
  }));

export const startDay = (placed: DayPlan["placed"]) =>
  mutate("Dia planejado", placed.map((p) => p.item), (i) => {
    const { time, min, moment, afterId } = placed.find((p) => p.item.id === i.id)!;
    // O tempo que costuma levar passa a valer, senão outra coisa caberia por cima.
    return { date: today(), time, moment, afterId, ...(min !== durationOf(i) && { durationMin: min }) };
  });

/** Tirar do Inbox com a data escolhida. */
export const decide = ({ date, time }: Pick<Item, "date" | "time">) => (i: Item) =>
  mutate("Decidido", [i], () => ({ date, time, inInbox: false, userEdited: true }));

export const setDuration = (durationMin: number) => (i: Item) =>
  mutate("Duração guardada", [i], () => ({ durationMin }));

export const setArea = (area: Area | null) => (i: Item) =>
  mutate(area ? `Área: ${area}` : "Sem área", [i], () => ({ area, userEdited: true }));

export const discard = (i: Item) => mutate("Descartado", [i], () => ({ status: "discarded" }));

export const rename = (i: Item, title: string) =>
  mutate("Título editado", [i], () => ({ title: title.trim() || i.title, userEdited: true }));

/** A edição do texto, já passada pelo parser (`editPatch`). */
export const edit = (i: Item, patch: Partial<Item>) => mutate("Editado", [i], () => patch);

/** Sem dia, a hora vale para hoje. */
export const setTime = (time: string | null) => (i: Item) =>
  mutate(time ? `Hora: ${time}` : "Sem hora", [i], (x) => ({
    time,
    moment: null,
    ...(time && !x.date && { date: today(), inInbox: false }),
    userEdited: true,
  }));

export const changeDuration = (min: number) => (i: Item) =>
  mutate(`Duração: ${formatDuration(min)}`, [i], () => ({ durationMin: min, userEdited: true }));

export const setType = (type: ItemType) => (i: Item) =>
  mutate(`Agora é ${TYPE_LABEL[type].toLowerCase()}`, [i], () => ({ type, userEdited: true }));

/** O que a pessoa confirmou de um pedido à IA. Um único Ctrl+Z desfaz tudo, inclusive o que foi criado. */
export async function applyChanges(all: Item[], changes: Change[], raw: string): Promise<string> {
  const label = changes.length === 1 ? "Feito pela IA" : `Feito pela IA: ${changes.length} mudanças`;
  const patches = new Map(changes.filter((c) => c.id && Object.keys(c.patch).length).map((c) => [c.id!, c.patch]));
  const items = all.filter((i) => patches.has(i.id));
  if (items.length) await mutate(label, items, (i) => patches.get(i.id)!);
  const news = changes.flatMap((c) => (c.create ? [c.create] : []));
  if (news.length) {
    const removed = (await saveCapture(raw, news, "skipped")).map((i) => ({ ...i, status: "discarded" as const }));
    if (items.length) undoStack.at(-1)!.items.push(...removed);
    else record({ label, items: removed });
  }
  return label;
}

/** Volta os itens ao estado guardado e guarda o de agora na outra pilha. */
async function swap(from: Snapshot[], to: Snapshot[]): Promise<string | null> {
  const snap = from.pop();
  if (!snap) return null;
  try {
    const current = await loadByIds(snap.items.map((i) => i.id));
    await writeAll(snap.items);
    to.push({ label: snap.label, items: current });
  } catch (e) {
    // Falha de gravação: o passo volta pra pilha e dá pra tentar de novo.
    // Item que sumiu não tem o que restaurar, então o passo é descartado.
    if (!(e instanceof ItemGoneError)) from.push(snap);
    throw e;
  }
  return snap.label;
}

export const undo = () => swap(undoStack, redoStack);
export const redo = () => swap(redoStack, undoStack);
