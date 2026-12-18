/**
 * Regras da Sincronização (docs/adr/0003-regras-da-sincronizacao.md).
 * Funções puras, usadas pelo app e pelo servidor.
 */

/** Quem fez a Alteração. A pessoa vence a IA. */
export type Origin = "person" | "ai";

/** Relógio lógico híbrido: tempo físico em ms e um contador para o mesmo ms. */
export interface Clock {
  ms: number;
  counter: number;
}

/** Uma mudança num campo de um item, feita num Aparelho. */
export interface Change {
  itemId: string;
  field: string;
  /** No tempo de foco (`spentSec`), é o acréscimo em segundos. */
  value: unknown;
  clock: Clock;
  device: string;
  origin: Origin;
}

interface FieldState {
  value: unknown;
  clock: Clock;
  device: string;
  origin: Origin;
}

/** Um item visto pela Sincronização: o valor vencedor de cada campo e os acréscimos de foco. */
export interface SyncedItem {
  id: string;
  fields: Readonly<Record<string, FieldState>>;
  /** Acréscimos de foco por Alteração, para não somar a mesma duas vezes. */
  focus: Readonly<Record<string, number>>;
}

/** Campos que não mudam depois da criação. */
export const CREATION_FIELDS: readonly string[] = ["id", "captureId", "raw", "createdAt"];
/** O tempo de foco trafega como acréscimo e é somado. */
export const FOCUS_FIELD = "spentSec";

/** Avança o relógio para um evento local. */
export function tickClock(last: Clock | null, nowMs: number): Clock {
  if (!last || nowMs > last.ms) return { ms: nowMs, counter: 0 };
  return { ms: last.ms, counter: last.counter + 1 };
}

/** Avança o relógio ao receber uma Alteração, para ficar à frente dela. */
export function receiveClock(last: Clock | null, remote: Clock, nowMs: number): Clock {
  const prev = last ?? { ms: 0, counter: -1 };
  const ms = Math.max(prev.ms, remote.ms, nowMs);
  if (ms === prev.ms && ms === remote.ms) {
    return { ms, counter: Math.max(prev.counter, remote.counter) + 1 };
  }
  if (ms === prev.ms) return { ms, counter: prev.counter + 1 };
  if (ms === remote.ms) return { ms, counter: remote.counter + 1 };
  return { ms, counter: 0 };
}

/** Ordena por relógio e desempata pelo Aparelho. */
export function compareClocks(
  a: { clock: Clock; device: string },
  b: { clock: Clock; device: string },
): number {
  if (a.clock.ms !== b.clock.ms) return a.clock.ms - b.clock.ms;
  if (a.clock.counter !== b.clock.counter) return a.clock.counter - b.clock.counter;
  return a.device < b.device ? -1 : a.device > b.device ? 1 : 0;
}

/** Identifica uma Alteração: um Aparelho não repete relógio. */
export function changeKey(change: Pick<Change, "itemId" | "field" | "clock" | "device">): string {
  return `${change.itemId}|${change.field}|${change.device}|${change.clock.ms}|${change.clock.counter}`;
}

/** Diz se `next` vence `current` no mesmo campo. */
function wins(next: FieldState, current: FieldState | undefined, field: string): boolean {
  if (!current) return true;
  if (CREATION_FIELDS.includes(field)) return false;
  if (next.origin !== current.origin) return next.origin === "person";
  return compareClocks(next, current) > 0;
}

export function emptyItem(id: string): SyncedItem {
  return { id, fields: {}, focus: {} };
}

/** Aplica uma Alteração. Não muda o item recebido. */
export function applyChange(item: SyncedItem, change: Change): SyncedItem {
  if (change.itemId !== item.id) return item;
  if (change.field === FOCUS_FIELD) {
    const key = changeKey(change);
    if (key in item.focus || typeof change.value !== "number") return item;
    return { ...item, focus: { ...item.focus, [key]: change.value } };
  }
  const next: FieldState = {
    value: change.value,
    clock: change.clock,
    device: change.device,
    origin: change.origin,
  };
  if (!wins(next, item.fields[change.field], change.field)) return item;
  return { ...item, fields: { ...item.fields, [change.field]: next } };
}

export function applyChanges(item: SyncedItem, changes: readonly Change[]): SyncedItem {
  return changes.reduce(applyChange, item);
}

/** O valor atual de cada campo, inclusive os que esta versão não conhece. */
export function valuesOf(item: SyncedItem): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [field, state] of Object.entries(item.fields)) values[field] = state.value;
  values[FOCUS_FIELD] = Object.values(item.focus).reduce((sum, sec) => sum + sec, 0);
  return values;
}

/** Junta dois estados do mesmo item, campo a campo. */
function mergeItem(a: SyncedItem, b: SyncedItem): SyncedItem {
  const fields = { ...a.fields };
  for (const [field, state] of Object.entries(b.fields)) {
    if (wins(state, fields[field], field)) fields[field] = state;
  }
  return { id: a.id, fields, focus: { ...a.focus, ...b.focus } };
}

/** Junção no primeiro login: todos os itens dos dois lados, sem perguntar. */
export function joinOnFirstLogin(
  local: readonly SyncedItem[],
  remote: readonly SyncedItem[],
): SyncedItem[] {
  const byId = new Map<string, SyncedItem>();
  for (const item of [...local, ...remote]) {
    const current = byId.get(item.id);
    byId.set(item.id, current ? mergeItem(current, item) : item);
  }
  return [...byId.values()];
}

/** Põe uma Alteração na fila de espera por internet. */
export function enqueue(queue: readonly Change[], change: Change): Change[] {
  const key = changeKey(change);
  if (queue.some((queued) => changeKey(queued) === key)) return [...queue];
  return [...queue, change];
}

/** Tira da fila as Alterações que o servidor confirmou. */
export function acknowledge(queue: readonly Change[], confirmed: readonly Change[]): Change[] {
  const keys = new Set(confirmed.map(changeKey));
  return queue.filter((change) => !keys.has(changeKey(change)));
}
