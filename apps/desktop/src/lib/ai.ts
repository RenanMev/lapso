import { invoke } from "@tauri-apps/api/core";
import {
  AI_PROVIDERS,
  AUDIO_PROVIDERS,
  AiHttpError,
  CHEAPEST,
  ClassifyError,
  classifyWithAi,
  listAiModels,
  toLocalStamp,
  type AiHttp,
  type AiTarget,
  type ParsedItem,
} from "@lapso/core";
import { applyAiResult, getSetting, markCapture, notifyChanged, pendingCaptures, setSetting } from "./db";

export type AiConfig = AiTarget & { key?: string };

export async function getAiSettings(id: "ai" | "audio" = "ai"): Promise<AiTarget> {
  const [provider, model, baseUrl] = await Promise.all(["provider", "model", "url"].map((k) => getSetting(`${id}_${k}`)));
  const known = (id === "ai" ? AI_PROVIDERS : AUDIO_PROVIDERS).find((p) => p.id === provider);
  return { provider: known?.id ?? "", model: model ?? "", baseUrl: baseUrl ?? "" };
}

export async function getAiConfig(id?: "ai" | "audio"): Promise<AiConfig | null> {
  const { provider, model, baseUrl } = await getAiSettings(id);
  return provider && model && baseUrl ? { provider, model, baseUrl } : null;
}

/** As IAs de texto, na ordem em que devem ser tentadas. */
export async function getTextAis(): Promise<AiConfig[]> {
  if ((await getSetting("ai_auto")) !== "1") {
    const config = await getAiConfig();
    return config ? [config] : [];
  }
  const on = (await getSetting("ai_auto_on"))?.split(",") ?? [];
  return CHEAPEST.filter((t) => on.includes(t.provider));
}

export interface AiUse {
  text: string;
  /** Vazio quando o Lapso entendeu sozinho. */
  model: string;
  /** As IAs que não responderam antes. */
  failed: string[];
}

export const getAiUses = async (): Promise<AiUse[]> => JSON.parse((await getSetting("ai_uses")) ?? "[]");

export async function logAiUse(use: AiUse): Promise<void> {
  try {
    await setSetting("ai_uses", JSON.stringify([use, ...(await getAiUses())].slice(0, 20)));
  } catch (e) {
    console.warn("Falha ao guardar qual modelo foi usado", e);
  }
}

export class AiOffline extends Error {}
export class AiSlow extends Error {}

export function explainAi(e: unknown, local: boolean): string {
  if (e instanceof AiOffline) {
    return local ? "Não achei a IA neste endereço. Ela está aberta?" : "Não deu pra falar com a IA. Confira a internet.";
  }
  if (e instanceof AiSlow) return "A IA demorou demais para responder. Tente de novo.";
  if (e instanceof ClassifyError) return "Este modelo não respondeu como o Lapso precisa. Tente outro.";
  if (e instanceof AiHttpError) {
    if (e.status === 401 || e.status === 403) return "A chave não foi aceita.";
    if (e.status === 402) return "A conta nessa IA está sem crédito.";
    if (e.status === 404) return "Modelo ou endereço não encontrado.";
    if (e.status === 429) return "Essa IA recusou por limite de uso ou falta de crédito.";
    if (e.status < 500) return "A IA recusou o pedido. Confira a chave e o modelo.";
  }
  return "A IA respondeu com erro. Tente de novo daqui a pouco.";
}

export async function request(command: string, req: object, signal?: AbortSignal): Promise<{ status: number; body: string }> {
  signal?.throwIfAborted();
  const id = crypto.randomUUID();
  const cancel = () => void invoke("cancel_ai_request", { id });
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await invoke(command, { req: { ...req, id } });
  } catch (e) {
    signal?.throwIfAborted();
    throw e === "timeout" ? new AiSlow() : new AiOffline(String(e));
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

export const aiHttp =
  (key?: string, signal?: AbortSignal): AiHttp =>
  (req) =>
    request("ai_request", { ...req, key }, signal);

export const listModels = (target: Omit<AiTarget, "model">, key?: string) => listAiModels(aiHttp(key), target);

/** Pede à primeira IA. Se ela falhar, vai para a próxima. */
export async function withFallback<T>(ais: AiConfig[], ask: (ai: AiConfig) => Promise<T>, signal?: AbortSignal) {
  const failed: string[] = [];
  for (const ai of ais) {
    try {
      return { result: await ask(ai), model: ai.model, failed };
    } catch (e) {
      signal?.throwIfAborted();
      failed.push(AI_PROVIDERS.find((p) => p.id === ai.provider)?.label ?? ai.provider);
      if (failed.length === ais.length) throw e;
    }
  }
  throw new AiOffline();
}

export async function classifyRemote(ais: AiConfig[], text: string, at: Date, signal?: AbortSignal): Promise<AiUse & { items: ParsedItem[] }> {
  const req = { text, now: toLocalStamp(at), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  const { result, ...use } = await withFallback(ais, (ai) => classifyWithAi(aiHttp(ai.key, signal), ai, req), signal);
  return { text, items: result, ...use };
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
    const ais = await getTextAis();
    if (!ais.length) {
      setState({ kind: "off" });
      return;
    }
    const queue = await pendingCaptures();
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i]!;
      setState({ kind: "working", pending: queue.length - i });
      try {
        const { items, ...use } = await classifyRemote(ais, c.raw, new Date(c.createdAt));
        await applyAiResult(c.captureId, items);
        changed = true;
        await logAiUse(use);
      } catch (e) {
        const giveUp = e instanceof ClassifyError || (!(e instanceof AiOffline) && c.attempts + 1 >= MAX_ATTEMPTS);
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
