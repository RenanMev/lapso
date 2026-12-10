import { invoke } from "@tauri-apps/api/core";
import {
  AI_PROVIDERS,
  AUDIO_PROVIDERS,
  ClassifyError,
  classifyWithAi,
  listAiModels,
  toLocalStamp,
  type AiHttp,
  type AiTarget,
  type ParsedItem,
} from "@lapso/core";
import { applyAiResult, getSetting, markCapture, notifyChanged, pendingCaptures } from "./db";

export type AiConfig = AiTarget & { key?: string };

export async function getAiSettings(id: "ai" | "audio" = "ai"): Promise<AiTarget> {
  const [provider, model, baseUrl] = await Promise.all(["provider", "model", "url"].map((k) => getSetting(`${id}_${k}`)));
  const known = (id === "ai" ? AI_PROVIDERS : AUDIO_PROVIDERS).find((p) => p.id === provider);
  return { provider: known?.id ?? "", model: model ?? "", baseUrl: baseUrl ?? "" };
}

export async function getAiConfig(): Promise<AiConfig | null> {
  const { provider, model, baseUrl } = await getAiSettings();
  return provider && model && baseUrl ? { provider, model, baseUrl } : null;
}

export class AiOffline extends Error {}

export const aiHttp =
  (key?: string): AiHttp =>
  async (req) => {
    try {
      return await invoke("ai_request", { req: { ...req, key } });
    } catch (e) {
      throw new AiOffline(String(e));
    }
  };

export const listModels = (target: Omit<AiTarget, "model">, key?: string) => listAiModels(aiHttp(key), target);

const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));

export function classifyRemote(cfg: AiConfig, text: string, at: Date, signal?: AbortSignal): Promise<ParsedItem[]> {
  const result = classifyWithAi(aiHttp(cfg.key), cfg, {
    text,
    now: toLocalStamp(at),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  return signal ? Promise.race([result, aborted(signal)]) : result;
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
