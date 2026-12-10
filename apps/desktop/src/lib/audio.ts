import { invoke, type Channel } from "@tauri-apps/api/core";
import { AiHttpError, listAudioModels, transcriptOf, transcriptionFields, type AiTarget } from "@lapso/core";
import { aiHttp, getAiConfig, request, type AiConfig } from "./ai";
import { getSetting } from "./db";

export const DEFAULT_VOICE_SHORTCUT = "Ctrl+Alt+M";

export interface VoiceSettings {
  config: AiConfig | null;
  mic: string;
  shortcut: string;
}

export async function getVoiceSettings(): Promise<VoiceSettings> {
  const [config, mic, shortcut] = await Promise.all([getAiConfig("audio"), getSetting("audio_mic"), getSetting("audio_shortcut")]);
  return { config, mic: mic ?? "", shortcut: shortcut || DEFAULT_VOICE_SHORTCUT };
}

export async function syncVoiceShortcut(next?: string): Promise<void> {
  const { config, shortcut } = await getVoiceSettings();
  await invoke("set_voice_shortcut", { accelerator: config ? (next ?? shortcut) : null });
}

export const listAudio = (target: Omit<AiTarget, "model">, key?: string) => listAudioModels(aiHttp(key), target);

export class NothingHeard extends Error {}

async function send(command: "test_transcription" | "transcribe_recording", { baseUrl, model, key }: AiConfig, signal?: AbortSignal): Promise<string> {
  const req = { url: `${baseUrl}/audio/transcriptions`, fields: transcriptionFields(model), key };
  const res = await request(command, req, signal).catch((e) => {
    throw e.message === "silent" ? new NothingHeard() : e;
  });
  if (res.status !== 200) throw new AiHttpError(res.status);
  return transcriptOf(res.body);
}

export const testAudio = (cfg: AiConfig) => send("test_transcription", cfg);

export const recorder = {
  start: (mic: string, onLevel: Channel<number>) => invoke("start_recording", { mic: mic || null, onLevel }),
  stop: () => invoke("stop_recording"),
  discard: () => invoke("discard_recording"),
  transcribe: async (cfg: AiConfig, signal: AbortSignal) => {
    const text = await send("transcribe_recording", cfg, signal);
    if (!text) throw new NothingHeard();
    return text;
  },
};
