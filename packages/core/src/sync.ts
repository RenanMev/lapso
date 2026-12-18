import { z } from "zod";

export type Origin = "person" | "ai";

export interface Clock {
  ms: number;
  counter: number;
}

export interface Change {
  itemId: string;
  field: string;
  value: unknown;
  clock: Clock;
  device: string;
  origin: Origin;
}

export const changeSchema = z.object({
  itemId: z.string().min(1).max(100),
  field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,40}$/),
  value: z.unknown(),
  clock: z.object({
    ms: z.number().int().nonnegative(),
    counter: z.number().int().nonnegative(),
  }),
  device: z.string().min(1).max(100),
  origin: z.enum(["person", "ai"]),
}) satisfies z.ZodType<Change>;

interface FieldState {
  value: unknown;
  clock: Clock;
  device: string;
  origin: Origin;
}

export interface SyncedItem {
  id: string;
  fields: Readonly<Record<string, FieldState>>;
  focus: Readonly<Record<string, number>>;
}

export const CREATION_FIELDS: readonly string[] = ["id", "captureId", "raw", "createdAt"];
export const FOCUS_FIELD = "spentSec";

export function tickClock(last: Clock | null, nowMs: number): Clock {
  if (!last || nowMs > last.ms) return { ms: nowMs, counter: 0 };
  return { ms: last.ms, counter: last.counter + 1 };
}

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

export function compareClocks(
  a: { clock: Clock; device: string },
  b: { clock: Clock; device: string },
): number {
  if (a.clock.ms !== b.clock.ms) return a.clock.ms - b.clock.ms;
  if (a.clock.counter !== b.clock.counter) return a.clock.counter - b.clock.counter;
  return a.device < b.device ? -1 : a.device > b.device ? 1 : 0;
}

export function changeKey(change: Pick<Change, "itemId" | "field" | "clock" | "device">): string {
  return `${change.itemId}|${change.field}|${change.device}|${change.clock.ms}|${change.clock.counter}`;
}

function wins(next: FieldState, current: FieldState | undefined, field: string): boolean {
  if (!current) return true;
  if (CREATION_FIELDS.includes(field)) return false;
  if (next.origin !== current.origin) return next.origin === "person";
  return compareClocks(next, current) > 0;
}

export function emptyItem(id: string): SyncedItem {
  return { id, fields: {}, focus: {} };
}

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

export function valuesOf(item: SyncedItem): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [field, state] of Object.entries(item.fields)) values[field] = state.value;
  values[FOCUS_FIELD] = Object.values(item.focus).reduce((sum, sec) => sum + sec, 0);
  return values;
}

function mergeItem(a: SyncedItem, b: SyncedItem): SyncedItem {
  const fields = { ...a.fields };
  for (const [field, state] of Object.entries(b.fields)) {
    if (wins(state, fields[field], field)) fields[field] = state;
  }
  return { id: a.id, fields, focus: { ...a.focus, ...b.focus } };
}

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

export function enqueue(queue: readonly Change[], change: Change): Change[] {
  const key = changeKey(change);
  if (queue.some((queued) => changeKey(queued) === key)) return [...queue];
  return [...queue, change];
}

export function acknowledge(queue: readonly Change[], confirmed: readonly Change[]): Change[] {
  const keys = new Set(confirmed.map(changeKey));
  return queue.filter((change) => !keys.has(changeKey(change)));
}
