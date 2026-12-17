import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  needsInbox,
  type AiStatus,
  type Area,
  type GoalPeriod,
  type Item,
  type ItemStatus,
  type ItemType,
  type ParsedItem,
} from "@lapso/core";
import type { DoneTask } from "./plan";

let dbPromise: Promise<Database> | null = null;
/** Todas as janelas abrem o mesmo arquivo; as migrações rodam no Rust. */
export const db = () =>
  (dbPromise ??= Database.load("sqlite:lapso.db").catch((error) => {
    dbPromise = null;
    throw error;
  }));

// ---------------------------------------------------------------------------
// Aviso entre janelas: a captura grava, a janela principal recarrega.

export const notifyChanged = () => emit("items-changed");
export const onChanged = (cb: () => void) => listen("items-changed", cb);

// ---------------------------------------------------------------------------

interface Row {
  id: string;
  capture_id: string;
  raw: string;
  type: ItemType;
  title: string;
  date: string | null;
  time: string | null;
  duration_min: number | null;
  area: Area | null;
  confidence: number;
  status: ItemStatus;
  in_inbox: number;
  ai_status: AiStatus;
  ai_attempts: number;
  user_edited: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  spent_sec: number;
  moment: string | null;
  lead_min: number | null;
  after_id: string | null;
  body: string | null;
  goal_target: number | null;
  goal_period: GoalPeriod | null;
  goal_progress: number;
  goal_at: string | null;
}

const toItem = (r: Row): Item => ({
  id: r.id,
  captureId: r.capture_id,
  raw: r.raw,
  type: r.type,
  title: r.title,
  date: r.date,
  time: r.time,
  durationMin: r.duration_min,
  area: r.area,
  confidence: r.confidence,
  status: r.status,
  inInbox: r.in_inbox === 1,
  aiStatus: r.ai_status,
  userEdited: r.user_edited === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  completedAt: r.completed_at,
  spentSec: r.spent_sec,
  moment: r.moment,
  leadMin: r.lead_min,
  afterId: r.after_id,
  body: r.body,
  target: r.goal_target,
  period: r.goal_period,
  progress: r.goal_progress,
  progressAt: r.goal_at,
});

/**
 * Tudo que a interface mostra: itens abertos e os concluídos recentes.
 * Uso pessoal cabe na memória; as telas filtram em JS.
 * `also`: um concluído antigo que a busca abriu.
 */
export async function loadItems(also: string | null = null): Promise<Item[]> {
  const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const rows = await (await db()).select<Row[]>(
    `SELECT * FROM items
     WHERE status = 'open' OR (status = 'done' AND (completed_at >= $1 OR id = $2))
     ORDER BY date IS NULL, date, time IS NULL, time, created_at`,
    [since, also],
  );
  return rows.map(toItem);
}

/** Tudo que passou pelo Lapso, inclusive concluídos antigos e descartados. Só para a busca. */
export async function loadAllItems(): Promise<Item[]> {
  return (await (await db()).select<Row[]>(`SELECT * FROM items`)).map(toItem);
}

/** Os itens com esses ids, em qualquer estado (para refazer o que foi desfeito). */
export async function loadByIds(ids: string[]): Promise<Item[]> {
  if (!ids.length) return [];
  const rows = await (await db()).select<Row[]>(
    `SELECT * FROM items WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(", ")})`,
    ids,
  );
  return rows.map(toItem);
}

const INSERT_ITEMS = `INSERT INTO items
  (id, capture_id, raw, type, title, date, time, duration_min, area, confidence,
   status, in_inbox, ai_status, ai_attempts, user_edited, created_at, updated_at, completed_at, moment, lead_min, body, goal_target, goal_period)`;

function itemValues(item: Item) {
  return [
    item.id, item.captureId, item.raw, item.type, item.title, item.date, item.time,
    item.durationMin, item.area, item.confidence, item.status, item.inInbox ? 1 : 0,
    item.aiStatus, 0, item.userEdited ? 1 : 0, item.createdAt, item.updatedAt,
    item.completedAt, item.moment, item.leadMin, item.body, item.target ?? null, item.period ?? null,
  ];
}

function newItem(captureId: string, raw: string, p: ParsedItem, aiStatus: AiStatus, createdAt: string): Item {
  return {
    ...p,
    id: crypto.randomUUID(),
    captureId,
    raw,
    status: "open",
    inInbox: needsInbox(p),
    aiStatus,
    userEdited: false,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
    spentSec: 0,
    afterId: null,
    body: p.body ?? null,
  };
}

export interface NewCapture {
  raw: string;
  parsed: ParsedItem[];
  aiStatus: AiStatus;
}

export const saveCapture = (raw: string, parsed: ParsedItem[], aiStatus: AiStatus) => saveCaptures([{ raw, parsed, aiStatus }]);

/** Grava na hora, antes de qualquer rede. Ou grava todas as capturas, ou nenhuma. */
export async function saveCaptures(captures: NewCapture[]): Promise<Item[]> {
  const now = new Date().toISOString();
  const items = captures.flatMap(({ raw, parsed, aiStatus }) => {
    const captureId = crypto.randomUUID();
    return parsed.map((p) => newItem(captureId, raw, p, aiStatus, now));
  });
  // Um único INSERT é atômico no SQLite, inclusive quando alguma linha falha.
  await (await db()).execute(
    `${INSERT_ITEMS}
     SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4,
            value ->> 5, value ->> 6, value ->> 7, value ->> 8, value ->> 9,
            value ->> 10, value ->> 11, value ->> 12, value ->> 13, value ->> 14,
            value ->> 15, value ->> 16, value ->> 17, value ->> 18, value ->> 19,
            value ->> 20, value ->> 21, value ->> 22
     FROM json_each($1)`,
    [JSON.stringify(items.map((item) => itemValues(item)))],
  );
  return items;
}

/** Ctrl+Enter: texto inteiro direto no Inbox, sem IA. */
export async function saveRawToInbox(raw: string): Promise<Item> {
  const [item] = await saveCapture(
    raw,
    [{ type: "task", title: raw.trim().replace(/\s*\n\s*/g, " "), date: null, time: null, durationMin: null, moment: null, leadMin: null, area: null, confidence: 0 }],
    "skipped",
  );
  return item!;
}

/**
 * Grava o estado completo de um item (usado para editar e para desfazer), menos o texto da nota.
 * Devolve `false` quando o id não existe mais (ex.: a IA trocou o lote).
 */
export async function writeItem(item: Item): Promise<boolean> {
  const result = await (await db()).execute(
    `UPDATE items SET type=$2, title=$3, date=$4, time=$5, duration_min=$6, area=$7,
       confidence=$8, status=$9, in_inbox=$10, ai_status=$11, user_edited=$12,
       updated_at=$13, completed_at=$14, moment=$15, after_id=$16, lead_min=$17,
       goal_target=$18, goal_period=$19, goal_progress=$20, goal_at=$21
     WHERE id=$1`,
    [
      item.id, item.type, item.title, item.date, item.time, item.durationMin, item.area,
      item.confidence, item.status, item.inInbox ? 1 : 0, item.aiStatus, item.userEdited ? 1 : 0,
      item.updatedAt, item.completedAt, item.moment, item.afterId, item.leadMin,
      // Um passo do histórico de antes das metas não tem estes campos.
      item.target ?? null, item.period ?? null, item.progress ?? 0, item.progressAt ?? null,
    ],
  );
  return result.rowsAffected > 0;
}

/** Grava só o texto da nota: ele muda a cada tecla, e o item que está na tela pode ter uma versão antiga. */
export async function writeBody(id: string, body: string | null): Promise<boolean> {
  const result = await (await db()).execute(`UPDATE items SET body=$2, user_edited=1, updated_at=$3 WHERE id=$1`, [
    id, body, new Date().toISOString(),
  ]);
  return result.rowsAffected > 0;
}

/** Desfaz (descarta) ou refaz (reabre) o que as capturas criaram. */
export async function setCaptureStatus(captureIds: string[], status: "open" | "discarded"): Promise<void> {
  await (await db()).execute(
    `UPDATE items SET status = $2, updated_at = $3, user_edited = 1
     WHERE capture_id IN (SELECT value FROM json_each($1)) AND status = $4`,
    [JSON.stringify(captureIds), status, new Date().toISOString(), status === "open" ? "discarded" : "open"],
  );
}

/** Soma tempo de foco. Fica fora do desfazer: o tempo passou de qualquer jeito. */
export async function addSpent(id: string, sec: number): Promise<void> {
  await (await db()).execute(`UPDATE items SET spent_sec = spent_sec + $2 WHERE id = $1`, [id, sec]);
}

/** Tarefas já feitas com tempo de foco, da mais recente para a mais antiga. */
export async function loadDoneTasks(): Promise<DoneTask[]> {
  return (await db()).select<DoneTask[]>(
    `SELECT title, duration_min AS durationMin, spent_sec AS spentSec FROM items
     WHERE status = 'done' AND type <> 'event' AND spent_sec >= 60
     ORDER BY completed_at DESC LIMIT 500`,
  );
}

// ---------------------------------------------------------------------------
// Fila da IA

export interface PendingCapture {
  captureId: string;
  raw: string;
  createdAt: string;
  attempts: number;
}

export async function pendingCaptures(): Promise<PendingCapture[]> {
  const rows = await (await db()).select<Array<{ capture_id: string; raw: string; created_at: string; attempts: number }>>(
    `SELECT capture_id, raw, MIN(created_at) AS created_at, MAX(ai_attempts) AS attempts
     FROM items WHERE ai_status = 'pending' GROUP BY capture_id ORDER BY created_at`,
  );
  return rows.map((r) => ({ captureId: r.capture_id, raw: r.raw, createdAt: r.created_at, attempts: r.attempts }));
}

export async function markCapture(captureId: string, status: AiStatus, attempts?: number) {
  await (await db()).execute(
    `UPDATE items SET ai_status=$2, ai_attempts=COALESCE($3, ai_attempts) WHERE capture_id=$1 AND ai_status='pending'`,
    [captureId, status, attempts ?? null],
  );
}

/**
 * Troca o resultado do parser local pelo da IA numa transação no Rust
 * (`capture_db.rs`). Se a pessoa já mexeu em algum item dessa captura
 * (editou, concluiu, aceitou), a escolha dela vale e a IA não sobrescreve
 * nada; se a captura sumiu, nada é recriado. Em falha, tudo volta ao que era
 * e a captura segue pendente.
 */
export async function applyAiResult(captureId: string, parsed: ParsedItem[]): Promise<void> {
  await db(); // o comando usa o pool que o plugin abre aqui
  const items = parsed.map((p) => ({
    id: crypto.randomUUID(),
    type: p.type,
    title: p.title,
    date: p.date,
    time: p.time,
    durationMin: p.durationMin,
    moment: p.moment,
    leadMin: p.leadMin,
    area: p.area,
    confidence: p.confidence,
    body: p.body ?? null,
    inInbox: needsInbox(p),
  }));
  await invoke("apply_ai_result", { captureId, items });
}

// ---------------------------------------------------------------------------
// Configurações

export async function getSetting(key: string): Promise<string | null> {
  const rows = await (await db()).select<Array<{ value: string }>>(`SELECT value FROM settings WHERE key=$1`, [key]);
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await (await db()).execute(
    `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    [key, value],
  );
}
