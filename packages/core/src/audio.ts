import { AI_PROVIDERS, ClassifyError, fetchModels, type AiHttp, type AiProvider, type AiTarget } from "./ai";

const inCloud = (id: string, recommended: string[], models: string[]): AiProvider => ({
  ...AI_PROVIDERS.find((p) => p.id === id)!,
  recommended,
  models,
});

export const AUDIO_PROVIDERS: readonly AiProvider[] = [
  inCloud("groq", ["whisper-large-v3-turbo"], ["whisper-large-v3"]),
  inCloud("openai", ["gpt-transcribe"], []),
  inCloud("mistral", ["voxtral-mini-transcribe-3"], ["voxtral-small-transcribe-3"]),
  inCloud("openrouter", ["openai/whisper-large-v3-turbo"], [
    "openai/gpt-transcribe",
    "mistralai/voxtral-mini-transcribe-3-0",
    "google/gemini-3.5-transcribe",
    "x-ai/grok-stt-2.0",
    "qwen/qwen3-asr-0.6b",
    "nvidia/parakeet-tdt-0.6b-v3",
    "cohere/transcribe-2",
    "elevenlabs/scribe-v2",
    "deepgram/nova-3",
  ]),
  { id: "local", label: "Servidor no seu computador", kind: "local", baseUrl: "http://localhost:8080/v1", recommended: [], models: [] },
  { id: "custom", label: "Outra compatível com a OpenAI", kind: "custom", baseUrl: "", recommended: [], models: [] },
];

const FILE_TRANSCRIPTION = /whisper|transcri|[-/](stt|asr)\b/i;
const NOT_FILE = /realtime|live|diarize/i;

export async function listAudioModels(http: AiHttp, t: Omit<AiTarget, "model">): Promise<string[]> {
  if (t.provider === "openrouter") return fetchModels(http, t, "/models?output_modalities=transcription");
  const ids = await fetchModels(http, t, "/models");
  const audio = ids.filter((id) => FILE_TRANSCRIPTION.test(id) && !NOT_FILE.test(id));
  return audio.length ? audio : t.provider === "local" || t.provider === "custom" ? ids : [];
}

export const transcriptionFields = (model: string): Record<string, string> => ({
  model,
  ...(model === "gpt-transcribe" ? { "languages[]": "pt" } : { language: "pt" }),
});

export function transcriptOf(body: string): string {
  try {
    const { text } = JSON.parse(body) as { text?: unknown };
    if (typeof text === "string") return text.trim();
  } catch {}
  throw new ClassifyError("unparsed");
}
