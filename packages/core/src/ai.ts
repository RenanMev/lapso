import { z } from "zod";
import { fromISODate, toISODate } from "./dates";
import { keepLinks } from "./keepLinks";
import { MAX_LEAD } from "./parser";
import {
  AREAS,
  ITEM_TYPES,
  classifyRequestSchema,
  classifyResponseSchema,
  type ClassifyRequest,
  type ParsedItem,
} from "./types";

const AI_SYSTEM = `Você é o classificador do Lapso, um app de captura rápida para pessoas com TDAH.
A pessoa escreveu ou falou às pressas, do jeito que veio. Transforme o texto em um ou mais itens.

Tipos:
- task: algo a fazer ("pagar boleto", "mandar proposta").
- event: compromisso com hora ou dia marcado, normalmente com outras pessoas ou num lugar ("reunião", "dentista", "call").
- reminder: algo que a pessoa quer ser lembrada ("lembrar de...", "não esquecer...").
- note: ideia, informação ou anotação sem ação ("ideia: ...", "a senha do wifi é...").

Regras:
- Uma frase pode ter vários itens: "reunião amanhã 15h e lembrar de mandar a proposta" vira um evento e um lembrete. Separe só quando forem coisas diferentes; "comprar pão, leite e ovos" é um item só.
- title: curto, em português, começando com maiúscula, sem a data e a hora e sem "lembrar de". Preserve nomes próprios e gírias da pessoa ("boleto da net").
- Links: quando puser um link no title, copie igual ao texto, sem resumir, cortar nem mudar nenhum caractere. Em note, o title diz do que se trata e não precisa do link.
- date: YYYY-MM-DD, resolvida a partir de "agora". "quinta" é a próxima quinta; se hoje é quinta, é a da semana que vem, a não ser que diga "hoje" ou "nesta". Sem data no texto: null. Se a frase dá a data só para o primeiro item e os outros claramente pertencem ao mesmo contexto, repita a data.
- time: HH:MM em 24h ou null. "às 3" sem período é 15:00. "de manhã" 09:00, "à tarde" 15:00, "à noite" 20:00.
- "daqui a 15 min", "daq 15 min" e "em 15 min" dizem quando começa: some a "agora" e preencha date e time. Não é duração.
- durationMin: só se o texto disser, ou 60 para evento com hora sem duração. Caso contrário null.
- moment: a situação que a pessoa usou no lugar da hora, como "depois do almoço" ou "antes de dormir", sem repetir no título. Caso contrário null.
- leadMin: quantos minutos antes a pessoa pediu para ser avisada ("me avisa 10 min antes" é 10, "meia hora antes" é 30, "reunião daqui a 4 min, me chama daqui a 1 min" é 3), sem repetir no título. O pedido não é outro item. Caso contrário null.
- area: trabalho, pessoal ou casa quando der pra inferir; senão null.
- confidence: de 0 a 1, o quanto você tem certeza do tipo e da data. Use menos de 0.6 quando o texto for ambíguo, curto demais ou quando você precisou chutar.
- Se a pessoa se corrigir ("amanhã, não, é hoje"), vale só a versão corrigida. A correção não vira outro item.
Nunca invente datas, horas ou detalhes que o texto não sugere.`;

function aiUserPrompt(req: ClassifyRequest): string {
  const weekday = new Date(`${req.now.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long" });
  return `Agora: ${req.now} (${weekday})${req.timezone ? `, fuso ${req.timezone}` : ""}.\n\nTexto:\n${req.text}`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export function sanitize(items: ParsedItem[]): ParsedItem[] {
  return items
    .map((it) => ({
      ...it,
      title: it.title.trim(),
      date: it.date && DATE_RE.test(it.date) && toISODate(fromISODate(it.date)) === it.date ? it.date : null,
      time: it.time && TIME_RE.test(it.time) ? it.time.replace(/^\d:/, "0$&").slice(0, 5) : null,
      moment: it.moment?.trim().slice(0, 60) || null,
      leadMin: it.leadMin && it.leadMin > 0 && it.leadMin <= MAX_LEAD ? it.leadMin : null,
      durationMin: it.durationMin && it.durationMin > 0 && it.durationMin <= 24 * 60 ? it.durationMin : null,
      confidence: Math.max(0, Math.min(1, it.confidence)),
    }))
    .filter((it) => it.title.length > 0);
}

export class ClassifyError extends Error {}

export class AiHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export interface AiProvider {
  id: string;
  label: string;
  baseUrl: string;
  kind: "cloud" | "local" | "custom";
  keyPage?: string;
  recommended: readonly string[];
  models: readonly string[];
  publicModels?: boolean;
}

export const AI_PROVIDERS: readonly AiProvider[] = [
  { id: "anthropic", label: "Claude (Anthropic)", kind: "cloud", baseUrl: "https://api.anthropic.com/v1", keyPage: "platform.claude.com/settings/keys", recommended: ["claude-haiku-5-5", "claude-haiku-4-5"], models: [
    "claude-sonnet-5-5",
    "claude-sonnet-5",
    "claude-sonnet-4-6",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-opus-4-8",
    "claude-opus-4-7",
    "claude-opus-4-6",
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-fable-5",
  ] },
  { id: "openai", label: "GPT (OpenAI)", kind: "cloud", baseUrl: "https://api.openai.com/v1", keyPage: "platform.openai.com/api-keys", recommended: ["gpt-6-luna", "gpt-5.6-luna", "gpt-5.4-mini"], models: [
    "gpt-6.1-terra",
    "gpt-5.6-terra",
    "gpt-6.2-sol",
    "gpt-6.1-sol",
    "gpt-6-sol",
    "gpt-5.6-sol",
    "gpt-5.5",
    "gpt-5.4",
    "gpt-5.2",
    "gpt-6.2-astra",
    "gpt-6-astra",
  ] },
  { id: "gemini", label: "Gemini (Google)", kind: "cloud", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyPage: "aistudio.google.com/apikey", recommended: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"], models: [
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3-flash-preview",
    "gemini-3.1-pro-preview",
    "gemini-4-argon",
    "gemma-4-26b-a4b-it",
    "gemma-4-31b-it",
  ] },
  { id: "groq", label: "Groq", kind: "cloud", baseUrl: "https://api.groq.com/openai/v1", keyPage: "console.groq.com/keys", recommended: ["openai/gpt-oss-20b"], models: [
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-120b",
    "minimaxai/minimax-m2.7",
    "meta-models/muse-spark-open",
  ] },
  { id: "mistral", label: "Mistral", kind: "cloud", baseUrl: "https://api.mistral.ai/v1", keyPage: "console.mistral.ai/api-keys", recommended: ["mistral-small-latest", "ministral-8b-latest", "ministral-14b-latest"], models: [
    "ministral-3b-latest",
    "mistral-medium-latest",
    "mistral-large-latest",
  ] },
  { id: "deepseek", label: "DeepSeek", kind: "cloud", baseUrl: "https://api.deepseek.com/v1", keyPage: "platform.deepseek.com/api_keys", recommended: ["deepseek-flash"], models: [
    "deepseek-v4-pro",
  ] },
  { id: "xai", label: "Grok (xAI)", kind: "cloud", baseUrl: "https://api.x.ai/v1", keyPage: "console.x.ai", recommended: ["grok-4.3", "grok-4.20-0309-non-reasoning"], models: [
    "grok-4.20-0309-reasoning",
    "grok-4.5",
    "grok-4.6",
    "grok-4.7",
  ] },
  { id: "openrouter", label: "OpenRouter", kind: "cloud", baseUrl: "https://openrouter.ai/api/v1", keyPage: "openrouter.ai/keys", recommended: ["openai/gpt-6-luna", "google/gemini-3.5-flash-lite", "anthropic/claude-haiku-5.5", "deepseek/deepseek-v4.1-flash-1017", "qwen/qwen3.8-flash"], models: [
    "qwen/qwen4-35b-a3b",
    "mistralai/mistral-small-2603",
    "x-ai/grok-4.3",
    "meta/muse-ember",
    "z-ai/glm-5.3-flash",
    "minimax/minimax-m3",
    "moonshotai/kimi-k2.6",
    "xiaomi/mimo-v2.6-flash",
    "tencent/hy4-flash",
    "nvidia/nemotron-3.5-lightning",
    "amazon/nova-2-lite-v1",
    "cohere/command-a-plus",
    "google/gemma-4-26b-a4b-it:free",
    "nvidia/nemotron-3.5-lightning:free",
    "openai/gpt-6.1-terra",
    "google/gemini-3.8-flash",
    "anthropic/claude-sonnet-5.5",
    "openai/gpt-6.2-sol",
    "google/gemini-4-argon",
    "anthropic/claude-opus-5.5",
  ], publicModels: true },
  { id: "ollama", label: "Ollama (no seu computador)", kind: "local", baseUrl: "http://localhost:11434/v1", recommended: [], models: [] },
  { id: "custom", label: "Outra compatível com a OpenAI", kind: "custom", baseUrl: "", recommended: [], models: [] },
];

const BIG_MODEL =
  /sonnet|opus|fable|mythos|terra|astra|argon|carbon|neon|cyber|wonder|kimi-k3|medium|large|ultra|codex|\b(sol|pro|max|o[13]|\d{3,}b)\b|\d-reasoning|(^|\/)gpt-[\d.]+o?(-20\d\d|-chat|$)|grok-4\.[5-9]/i;

export const isBigModel = (model: string) => BIG_MODEL.test(model);

export interface AiTarget {
  provider: string;
  baseUrl: string;
  model: string;
}

/** Os modelos de "Escolher o modelo por mim", do mais barato ao mais caro. Preços conferidos em dezembro de 2026. */
export const CHEAPEST: readonly AiTarget[] = [
  ["openai", "gpt-6-luna"],
  ["anthropic", "claude-haiku-5-5"],
  ["openrouter", "openai/gpt-6-luna"],
  ["deepseek", "deepseek-flash"],
  ["mistral", "mistral-small-latest"],
  ["groq", "openai/gpt-oss-20b"],
  ["gemini", "gemini-3.1-flash-lite"],
].map(([provider, model]) => ({ provider: provider!, model: model!, baseUrl: AI_PROVIDERS.find((p) => p.id === provider)!.baseUrl }));

export interface AiHttpRequest {
  url: string;
  headers: Record<string, string>;
  auth: "bearer" | "x-api-key";
  body?: string;
}
export type AiHttp = (req: AiHttpRequest) => Promise<{ status: number; body: string }>;

const isAnthropic = (t: Pick<AiTarget, "provider">) => t.provider === "anthropic";

export async function send(http: AiHttp, t: Omit<AiTarget, "model">, path: string, body?: unknown) {
  return http({
    url: t.baseUrl + path,
    auth: isAnthropic(t) ? "x-api-key" : "bearer",
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(isAnthropic(t) ? { "anthropic-version": "2023-06-01" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ClassifyError("unparsed");
  }
}

const NOT_TEXT = /embed|tts|whisper|dall-e|image|imagen|veo|sora|moderation|audio|realtime|transcri|rerank|ocr|banana|lyria|guard|:batch$/i;

export async function fetchModels(http: AiHttp, t: Omit<AiTarget, "model">, path: string): Promise<string[]> {
  const res = await send(http, t, path);
  if (res.status !== 200) throw new AiHttpError(res.status);
  const { data } = json(res.body) as { data?: Array<{ id?: unknown }> };
  const ids = (data ?? []).map((m) => String(m.id ?? "").replace(/^models\//, ""));
  return [...new Set(ids)].filter(Boolean).sort();
}

export async function listAiModels(http: AiHttp, t: Omit<AiTarget, "model">): Promise<string[]> {
  const ids = await fetchModels(http, t, isAnthropic(t) ? "/models?limit=100" : "/models");
  return ids.filter((id) => !NOT_TEXT.test(id));
}

const FORMAT = `

Responda só com um JSON, sem nenhum texto antes ou depois, neste formato:
{"items":[{"type":"task|event|reminder|note","title":"...","date":"YYYY-MM-DD ou null","time":"HH:MM ou null","durationMin":"número ou null","moment":"... ou null","leadMin":"número ou null","area":"trabalho|pessoal|casa ou null","confidence":0.9}]}`;

const { $schema: _, ...JSON_SCHEMA } = z.toJSONSchema(classifyResponseSchema, {
  override: ({ jsonSchema }) => {
    delete jsonSchema.minimum;
    delete jsonSchema.maximum;
  },
});

const OPENAI_FORMATS = [
  { response_format: { type: "json_schema", json_schema: { name: "itens", strict: true, schema: JSON_SCHEMA } } },
  { response_format: { type: "json_object" } },
  {},
];
const ANTHROPIC_FORMATS = [
  { output_config: { effort: "low", format: { type: "json_schema", schema: JSON_SCHEMA } } },
  { output_config: { format: { type: "json_schema", schema: JSON_SCHEMA } } },
  {},
];
/** O raciocínio vem ligado, é cobrado como resposta, e separar uma frase não precisa dele. */
const LESS_THINKING: Record<string, object> = {
  openai: { reasoning_effort: "none" },
  openrouter: { reasoning: { effort: "none" } },
  deepseek: { thinking: { type: "disabled" } },
  groq: { reasoning_effort: "low" },
};
export const lessThinking = (provider: string): object | undefined => LESS_THINKING[provider];
const knownFormat = new Map<string, number>();

export async function classifyWithAi(http: AiHttp, t: AiTarget, req: ClassifyRequest): Promise<ParsedItem[]> {
  if (!classifyRequestSchema.safeParse(req).success) throw new ClassifyError("invalid");
  const less = !isBigModel(t.model) && LESS_THINKING[t.provider];
  // Nem todo modelo aceita: se recusar, tenta de novo sem.
  const openAi = less ? OPENAI_FORMATS.flatMap((f) => [{ ...f, ...less }, f]) : OPENAI_FORMATS;
  const formats = isAnthropic(t) ? ANTHROPIC_FORMATS : openAi;
  const cacheKey = `${t.baseUrl} ${t.model}`;
  const system = AI_SYSTEM + FORMAT;
  const user = { role: "user", content: aiUserPrompt(req) };

  for (let i = knownFormat.get(cacheKey) ?? 0; ; i++) {
    const res = isAnthropic(t)
      ? await send(http, t, "/messages", { model: t.model, max_tokens: 4096, system, messages: [user], ...formats[i] })
      : await send(http, t, "/chat/completions", {
          model: t.model,
          messages: [{ role: "system", content: system }, user],
          ...formats[i],
        });
    if ((res.status === 400 || res.status === 422) && i < formats.length - 1) continue;
    if (res.status !== 200) throw new AiHttpError(res.status);
    knownFormat.set(cacheKey, i);
    const text = isAnthropic(t) ? anthropicText(json(res.body)) : openAiText(json(res.body));
    return keepLinks(sanitize(parseAiItems(text)), req.text).map((it) => (it.time ? { ...it, date: it.date ?? req.now.slice(0, 10) } : it));
  }
}

function anthropicText(body: unknown): string {
  const r = body as { stop_reason?: string; content?: Array<{ type: string; text?: string }> };
  if (r.stop_reason === "refusal" || r.stop_reason === "max_tokens") throw new ClassifyError(r.stop_reason);
  return (r.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("");
}

function openAiText(body: unknown): string {
  const r = body as {
    choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
  };
  const choice = r.choices?.[0];
  if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new ClassifyError("refusal");
  if (choice?.finish_reason === "length") throw new ClassifyError("max_tokens");
  return choice?.message?.content ?? "";
}

const looseItemSchema = z.object({
  type: z.enum(ITEM_TYPES),
  title: z.string().trim().min(1),
  date: z.string().nullable().catch(null),
  time: z.string().nullable().catch(null),
  durationMin: z.coerce.number().int().nullable().catch(null),
  moment: z.string().nullable().catch(null),
  leadMin: z.coerce.number().int().nullable().catch(null),
  area: z.enum(AREAS).nullable().catch(null),
  confidence: z.coerce.number().catch(0.5),
});

const looseResponseSchema = z.object({ items: z.array(looseItemSchema) });

export function parseAiItems(text: string): ParsedItem[] {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const result = looseResponseSchema.safeParse(json(clean.slice(clean.indexOf("{"), clean.lastIndexOf("}") + 1)));
  if (!result.success) throw new ClassifyError("unparsed");
  return result.data.items;
}
