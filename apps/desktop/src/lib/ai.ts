/**
 * Cliente da IA. O texto vai só para o servidor do Lapso, que guarda a chave
 * da Anthropic; o app nunca vê chave de IA.
 */
import { classifyResponseSchema, toLocalStamp, type ParsedItem } from "@lapso/core";
import { applyAiResult, getSetting, markCapture, notifyChanged, pendingCaptures } from "./db";

export interface AiConfig {
  url: string;
  token: string;
}

export async function getAiConfig(): Promise<AiConfig | null> {
  const url = (await getSetting("api_url"))?.trim().replace(/\/+$/, "");
  if (!url) return null;
  return { url, token: (await getSetting("api_token")) ?? "" };
}

/** Sem rede ou servidor fora do ar: tenta de novo depois, sem contar tentativa. */
export class AiOffline extends Error {}
/** O servidor respondeu com erro: conta como tentativa. */
export class AiUnavailable extends Error {}
export class AiRejected extends Error {}

export async function classifyRemote(
  cfg: AiConfig,
  text: string,
  at: Date,
  signal?: AbortSignal,
): Promise<ParsedItem[]> {
  let res: Response;
  try {
    res = await fetch(`${cfg.url}/v1/classify`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}),
      },
      body: JSON.stringify({
        text,
        now: toLocalStamp(at),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      signal: signal ?? AbortSignal.timeout(20_000),
    });
  } catch (e) {
    if ((e as Error).name === "AbortError" && signal?.aborted) throw e;
    throw new AiOffline((e as Error).message);
  }
  // 400/422: o texto não serve pra IA; tentar de novo não adianta.
  if (res.status === 400 || res.status === 422) throw new AiRejected(String(res.status));
  if (!res.ok) throw new AiUnavailable(`HTTP ${res.status}`);
  return classifyResponseSchema.parse(await res.json()).items;
}

// ---------------------------------------------------------------------------
// Status mostrado na barra lateral

export type AiState =
  | { kind: "off" }
  | { kind: "idle" }
  | { kind: "working"; pending: number }
  | { kind: "offline"; pending: number };

let state: AiState = { kind: "idle" };
const subs = new Set<() => void>();
const setState = (s: AiState) => {
  state = s;
  subs.forEach((f) => f());
};
export const aiState = {
  get: () => state,
  subscribe: (f: () => void) => {
    subs.add(f);
    return () => subs.delete(f);
  },
};

// ---------------------------------------------------------------------------
// Fila: roda na janela principal, que fica viva escondida na bandeja.

const MAX_ATTEMPTS = 6;
let running = false;

export async function processQueue(): Promise<void> {
  if (running) return;
  running = true;
  let changed = false;
  try {
    const cfg = await getAiConfig();
    if (!cfg) {
      setState({ kind: "off" });
      return;
    }
    const queue = await pendingCaptures();
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i]!;
      setState({ kind: "working", pending: queue.length - i });
      try {
        const items = await classifyRemote(cfg, c.raw, new Date(c.createdAt));
        await applyAiResult(c.captureId, items);
        changed = true;
      } catch (e) {
        const giveUp = e instanceof AiRejected || (!(e instanceof AiOffline) && c.attempts + 1 >= MAX_ATTEMPTS);
        if (giveUp) {
          // Fica o resultado do parser local.
          await markCapture(c.captureId, "failed");
          changed = true;
          continue;
        }
        if (!(e instanceof AiOffline)) await markCapture(c.captureId, "pending", c.attempts + 1);
        setState({ kind: "offline", pending: queue.length - i });
        return;
      }
    }
    setState({ kind: "idle" });
  } finally {
    running = false;
    if (changed) await notifyChanged();
  }
}
