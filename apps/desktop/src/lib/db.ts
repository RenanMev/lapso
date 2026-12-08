import Database from "@tauri-apps/plugin-sql";
import { emit, listen } from "@tauri-apps/api/event";
import {
  needsInbox,
  type AiStatus,
  type Area,
  type Item,
  type ItemStatus,
  type ItemType,
  type ParsedItem,
} from "@lapso/core";

let dbPromise: Promise<Database> | null = null;
/** As duas janelas abrem o mesmo arquivo; as migrações rodam no Rust. */
export const db = () => (dbPromise ??= Database.load("sqlite:lapso.db"));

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
});

/**
 * Tudo que a interface mostra: itens abertos e os concluídos recentes.
 * Uso pessoal cabe na memória; as telas filtram em JS.
 */
export async function loadItems(): Promise<Item[]> {
  const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const rows = await (await db()).select<Row[]>(
    `SELECT * FROM items
     WHERE status = 'open' OR (status = 'done' AND completed_at >= $1)
     ORDER BY date IS NULL, date, time IS NULL, time, created_at`,
    [since],
  );
  return rows.map(toItem);
}

const INSERT_SQL = `INSERT INTO items
  (id, capture_id, raw, type, title, date, time, duration_min, area, confidence,
   status, in_inbox, ai_status, ai_attempts, user_edited, created_at, updated_at, completed_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`;

async function insertItem(item: Item, attempts = 0) {
  await (await db()).execute(INSERT_SQL, [
    item.id, item.captureId, item.raw, item.type, item.title, item.date, item.time,
    item.durationMin, item.area, item.confidence, item.status, item.inInbox ? 1 : 0,
    item.aiStatus, attempts, item.userEdited ? 1 : 0, item.createdAt, item.updatedAt,
    item.completedAt,
  ]);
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
  };
}

/** Grava uma captura na hora, antes de qualquer rede. */
export async function saveCapture(raw: string, parsed: ParsedItem[], aiStatus: AiStatus): Promise<Item[]> {
  const captureId = crypto.randomUUID();
  const now = new Date().toISOString();
  const items = parsed.map((p) => newItem(captureId, raw, p, aiStatus, now));
  for (const it of items) await insertItem(it);
  return items;
}

/** Ctrl+Enter: texto inteiro direto no Inbox, sem IA. */
export async function saveRawToInbox(raw: string): Promise<Item> {
  const [item] = await saveCapture(
    raw,
    [{ type: "task", title: raw.trim(), date: null, time: null, durationMin: null, area: null, confidence: 0 }],
    "skipped",
  );
  return item!;
}

/** Grava o estado completo de um item (usado para editar e para desfazer). */
export async function writeItem(item: Item): Promise<void> {
  await (await db()).execute(
    `UPDATE items SET type=$2, title=$3, date=$4, time=$5, duration_min=$6, area=$7,
       confidence=$8, status=$9, in_inbox=$10, ai_status=$11, user_edited=$12,
       updated_at=$13, completed_at=$14
     WHERE id=$1`,
    [
      item.id, item.type, item.title, item.date, item.time, item.durationMin, item.area,
      item.confidence, item.status, item.inInbox ? 1 : 0, item.aiStatus, item.userEdited ? 1 : 0,
      item.updatedAt, item.completedAt,
    ],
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
 * Troca o resultado do parser local pelo da IA. Se a pessoa já mexeu em algum
 * item dessa captura (editou, concluiu, aceitou), a escolha dela vale e a IA
 * não sobrescreve nada.
 */
export async function applyAiResult(captureId: string, parsed: ParsedItem[]): Promise<void> {
  const d = await db();
  const rows = await d.select<Row[]>(`SELECT * FROM items WHERE capture_id=$1`, [captureId]);
  const current = rows.map(toItem);
  const touched = current.some((i) => i.userEdited || i.status !== "open" || i.aiStatus !== "pending");
  if (touched || parsed.length === 0) {
    await markCapture(captureId, "done");
    return;
  }
  const first = current[0]!;
  await d.execute(`DELETE FROM items WHERE capture_id=$1`, [captureId]);
  for (const p of parsed) await insertItem(newItem(captureId, first.raw, p, "done", first.createdAt));
}

// ---------------------------------------------------------------------------
// Configurações (URL e token do servidor do Lapso)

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
