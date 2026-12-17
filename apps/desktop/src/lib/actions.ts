/** Ações sobre itens. Toda ação guarda o estado anterior para o Ctrl+Z. */
import { TYPE_LABEL, addDays, formatDuration, fromISODate, goalProgress, goalText, hasDay, isCounted, isReached, toHHMM, toISODate, type Area, type Item, type ItemType } from "@lapso/core";
import { getSetting, loadByIds, saveCapture, setCaptureStatus, setSetting, writeBody, writeItem } from "./db";
import type { Change } from "./agent";
import { goalPatch } from "./edit";
import type { DayPlan } from "./plan";
import { dayName, durationOf } from "./views";

/**
 * Um passo do histórico: o estado de antes dos itens mudados e, numa captura,
 * o status para onde os itens dela voltam (descartados ao desfazer, abertos ao refazer).
 */
interface Snapshot {
  label: string;
  items: Item[];
  /** `id` é uma lista quando cada linha colada virou uma captura. */
  capture?: { id: string | string[]; status: "open" | "discarded" };
  /** O texto de antes de uma nota. Fica à parte dos itens, para nenhuma outra ação gravar um texto antigo. */
  note?: { id: string; body: string | null };
}

interface History {
  undo: Snapshot[];
  /** O que foi desfeito, para o Ctrl+Shift+Z. Uma ação nova esvazia. */
  redo: Snapshot[];
}

/** O histórico fica no banco: vale depois de reabrir o app e é o mesmo na barra de captura. */
const HISTORY_KEY = "history";
const MAX_UNDO = 20;

async function history(): Promise<History> {
  try {
    const h = JSON.parse((await getSetting(HISTORY_KEY)) ?? "") as History;
    if (Array.isArray(h.undo) && Array.isArray(h.redo)) return h;
  } catch {
    // Sem histórico ainda, ou de uma versão antiga: começa vazio.
  }
  return { undo: [], redo: [] };
}

const keep = (h: History) =>
  setSetting(HISTORY_KEY, JSON.stringify({ undo: h.undo.slice(-MAX_UNDO), redo: h.redo.slice(-MAX_UNDO) }));

// Um passo de cada vez: duas ações seguidas não leem o mesmo histórico.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

const record = (snap: Snapshot) =>
  serial(async () => {
    const h = await history();
    h.undo.push(snap);
    h.redo = [];
    await keep(h);
  });

/** Uma captura feita na barra: desfazer descarta o que ela criou, mesmo depois de a IA refinar os itens. */
export const recordCapture = (id: string | string[], label: string) =>
  record({ label, items: [], capture: { id, status: "discarded" } });

/** O item não existe mais com esse id: a IA refinou a captura enquanto ele estava na tela. */
export class ItemGoneError extends Error {
  constructor() {
    super("Esse item foi atualizado pela IA. Selecione-o de novo.");
  }
}

async function writeAll(items: Item[]): Promise<void> {
  for (const i of items) if (!(await writeItem({ ...i, userEdited: true }))) throw new ItemGoneError();
}

/** Grava a mudança e devolve o estado de antes do que foi gravado de fato, mesmo se algo falhar no meio. */
async function write(items: Item[], change: (i: Item) => Partial<Item>, written: Item[]): Promise<void> {
  const now = new Date().toISOString();
  for (const i of items.map((x) => ({ ...x }))) {
    const next = change(i);
    // Quem muda o dia ou a hora de uma tarefa solta ela do evento que vinha antes.
    const free = i.afterId && ("date" in next || "time" in next) ? { afterId: null, moment: null } : {};
    await writeAll([{ ...i, ...free, ...next, updatedAt: now }]);
    written.push(i);
  }
}

/** Um item, ou a seleção inteira. */
export type Target = Item | Item[];

/** Só entra no histórico o que foi gravado de fato. `many` completa "3 itens …". */
async function mutate(one: string, many: string, target: Target, change: (i: Item) => Partial<Item>): Promise<string> {
  const items = [target].flat();
  const label = items.length === 1 ? one : `${items.length} itens ${many}`;
  const written: Item[] = [];
  try {
    await write(items, change, written);
  } finally {
    // Sem esperar: a fila garante que um Ctrl+Z logo em seguida já encontra este passo.
    if (written.length) record({ label, items: written }).catch((e) => console.warn("Falha ao guardar o histórico", e));
  }
  return label;
}

const today = () => toISODate(new Date());
const tomorrow = () => toISODate(addDays(new Date(), 1));

/** Numa seleção misturada, conclui os que faltam. O que foi descartado volta a ficar aberto. */
export const toggleDone = (target: Target) => {
  const open = [target].flat().filter((i) => i.status === "open");
  return open.length
    ? mutate("Concluído", "concluídos", open, () => ({ status: "done", completedAt: new Date().toISOString() }))
    : mutate("Reaberto", "reabertos", target, () => ({ status: "open", completedAt: null }));
};

/** Quanto já foi feito de uma meta, sem passar do alvo. */
export const setProgress = (count: (i: Item) => number) => async (target: Target) => {
  const day = today();
  const next = (i: Item): Partial<Item> => ({ progress: Math.max(0, Math.min(i.target!, count(i))), progressAt: day });
  const list = [target].flat();
  const first = list[0]!;
  return mutate(`Meta: ${goalText({ ...first, ...next(first), date: null }, day)}`, "avançados", list, next);
};

/** Soma 1 nas metas que ainda não chegaram ao alvo. `null`: não há o que somar. */
export const advance = (target: Target): Promise<string | null> =>
  // Lê do banco, um passo de cada vez: dois toques seguidos somam 2.
  serial(async () => {
    const day = today();
    const now = await loadByIds([target].flat().map((i) => i.id));
    const list = now.filter((i) => i.status === "open" && isCounted(i) && !isReached(i, day));
    return list.length ? setProgress((i) => goalProgress(i, day) + 1)(list) : null;
  });

export const deferToTomorrow = (i: Target) =>
  mutate("Adiado pra amanhã", "adiados pra amanhã", i, () => ({ date: tomorrow(), inInbox: false, userEdited: true }));

export const snooze = (i: Target) => {
  const at = new Date(Date.now() + 15 * 60_000);
  return mutate("Adiado 15 min", "adiados 15 min", i, () => ({ date: toISODate(at), time: toHHMM(at), leadMin: null, inInbox: false }));
};

export const deferTo = (date: string) => (i: Target) =>
  mutate("Adiado", "adiados", i, () => ({ date, inInbox: false, userEdited: true }));

/** Arrastar para outro dia: a hora continua. */
export const moveToDay = (date: string) => (i: Target) =>
  mutate(`Movido para ${dayName(date, today())}`, `movidos para ${dayName(date, today())}`, i, () => ({ date, inInbox: false }));

/** Arrastar para um horário de hoje. */
export const moveToTime = (time: string) => (i: Target) =>
  mutate(`Movido para ${time}`, `movidos para ${time}`, i, () => ({ date: today(), time, moment: null, inInbox: false }));

/** O dia ao lado; o que está atrasado ou sem dia conta a partir de hoje. `null` quando seria antes de hoje. */
export function dayBeside(i: Item, delta: 1 | -1): string | null {
  const from = i.date && i.date > today() ? i.date : today();
  const date = toISODate(addDays(fromISODate(from), delta));
  return date < today() ? null : date;
}

export const shiftDay = (delta: 1 | -1) => (target: Target) => {
  const items = [target].flat().filter((i) => dayBeside(i, delta));
  const day = items[0] && dayName(dayBeside(items[0], delta)!, today());
  return mutate(`Movido para ${day}`, `movidos para o dia ${delta > 0 ? "seguinte" : "anterior"}`, items, (i) => ({ date: dayBeside(i, delta)!, inInbox: false }));
};

export const bringToToday = (i: Target) =>
  mutate("Trazido pra hoje", "trazidos pra hoje", i, (x) => ({
    date: today(),
    time: x.time && x.time > toHHMM(new Date()) ? x.time : null,
    inInbox: false,
    userEdited: true,
  }));

export const startDay = (placed: DayPlan["placed"]) =>
  mutate("Dia planejado", "planejados", placed.map((p) => p.item), (i) => {
    const { time, min, moment, afterId } = placed.find((p) => p.item.id === i.id)!;
    // O tempo que costuma levar passa a valer, senão outra coisa caberia por cima.
    return { date: today(), time, moment, afterId, ...(min !== durationOf(i) && { durationMin: min }) };
  });

/** Tirar do Inbox com a data escolhida. */
export const decide = ({ date, time }: Pick<Item, "date" | "time">) => (i: Target) =>
  mutate("Decidido", "decididos", i, () => ({ date, time, inInbox: false, userEdited: true }));

export const setDuration = (durationMin: number) => (i: Target) =>
  mutate("Duração guardada", "com a duração guardada", i, () => ({ durationMin }));

export const setArea = (area: Area | null) => (i: Target) =>
  mutate(area ? `Área: ${area}` : "Sem área", area ? `na área ${area}` : "sem área", i, () => ({ area, userEdited: true }));

export const discard = (i: Target) => mutate("Descartado", "descartados", i, () => ({ status: "discarded" }));

export const rename = (i: Item, title: string) =>
  mutate("Título editado", "editados", i, () => ({ title: title.trim() || i.title, userEdited: true }));

/** A edição do texto, já passada pelo parser (`editPatch`). */
export const edit = (i: Item, patch: Partial<Item>) => mutate("Editado", "editados", i, () => patch);

/**
 * Grava o texto da nota. `before` é o texto de antes e entra no histórico: vem só na primeira
 * gravação de cada edição, para um Ctrl+Z desfazer a edição inteira, e não uma tecla.
 */
export const writeNote = (id: string, body: string, before?: string | null) =>
  serial(async () => {
    if (!(await writeBody(id, body || null))) throw new ItemGoneError();
    if (before === undefined) return;
    const h = await history();
    h.undo.push({ label: "Texto da nota", items: [], note: { id, body: before } });
    h.redo = [];
    await keep(h);
  });

/** Sem dia, a hora vale para hoje. */
export const setTime = (time: string | null) => (i: Target) =>
  mutate(time ? `Hora: ${time}` : "Sem hora", time ? `às ${time}` : "sem hora", i, (x) => ({
    time,
    moment: null,
    ...(time && !x.date && { date: today(), inInbox: false }),
    userEdited: true,
  }));

export const changeDuration = (min: number) => (i: Target) =>
  mutate(`Duração: ${formatDuration(min)}`, `com ${formatDuration(min)}`, i, () => ({ durationMin: min, userEdited: true }));

export const setType = (type: ItemType) => (i: Target) =>
  mutate(`Agora é ${TYPE_LABEL[type].toLowerCase()}`, `agora são ${TYPE_LABEL[type].toLowerCase()}s`, i, (x) => {
    if (type === "goal") return goalPatch(x, x.title, new Date());
    // Nota e meta vivem sem dia; os outros tipos, sem dia, só aparecem no Inbox.
    return { type, userEdited: true, ...(hasDay({ type }) && !x.date && { inInbox: true }) };
  });

/** O que a pessoa confirmou de um pedido à IA. Um único Ctrl+Z desfaz tudo, inclusive o que foi criado. */
export async function applyChanges(all: Item[], changes: Change[], raw: string): Promise<string> {
  const label = changes.length === 1 ? "Feito pela IA" : `Feito pela IA: ${changes.length} mudanças`;
  const patches = new Map(changes.filter((c) => c.id && Object.keys(c.patch).length).map((c) => [c.id!, c.patch]));
  const items = all.filter((i) => patches.has(i.id));
  const written: Item[] = [];
  let capture: Snapshot["capture"];
  try {
    await write(items, (i) => patches.get(i.id)!, written);
    const news = changes.flatMap((c) => (c.create ? [c.create] : []));
    if (news.length) capture = { id: (await saveCapture(raw, news, "skipped"))[0]!.captureId, status: "discarded" };
  } finally {
    if (written.length || capture) record({ label, items: written, capture }).catch((e) => console.warn("Falha ao guardar o histórico", e));
  }
  return label;
}

/** Volta ao estado guardado e guarda o de agora na outra pilha. */
const swap = (from: "undo" | "redo") =>
  serial(async (): Promise<string | null> => {
    const h = await history();
    const to = from === "undo" ? "redo" : "undo";
    const snap = h[from].pop();
    if (!snap) return null;
    try {
      const current = await loadByIds(snap.items.map((i) => i.id));
      await writeAll(snap.items);
      const [noted] = snap.note ? await loadByIds([snap.note.id]) : [];
      if (snap.note && !(await writeBody(snap.note.id, snap.note.body))) throw new ItemGoneError();
      const note = noted && { id: noted.id, body: noted.body };
      if (snap.capture) await setCaptureStatus([snap.capture.id].flat(), snap.capture.status);
      const capture = snap.capture && { id: snap.capture.id, status: snap.capture.status === "open" ? "discarded" : "open" } as const;
      h[to].push({ label: snap.label, items: current, capture, note });
    } catch (e) {
      // Falha de gravação: o passo fica na pilha e dá pra tentar de novo.
      // Item que sumiu não tem o que restaurar, então o passo é descartado.
      if (e instanceof ItemGoneError) await keep(h);
      throw e;
    }
    await keep(h);
    return snap.label;
  });

export const undo = () => swap("undo");
export const redo = () => swap("redo");
