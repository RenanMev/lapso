import { invoke } from "@tauri-apps/api/core";
import { AiHttpError, listAudioModels, transcriptOf, transcriptionFields, type AiTarget } from "@lapso/core";
import { AiOffline, aiHttp, type AiConfig } from "./ai";

export const listAudio = (target: Omit<AiTarget, "model">, key?: string) => listAudioModels(aiHttp(key), target);

export async function testAudio({ baseUrl, model, key }: AiConfig): Promise<void> {
  const req = { url: `${baseUrl}/audio/transcriptions`, fields: transcriptionFields(model), key };
  const res = await invoke<{ status: number; body: string }>("test_transcription", { req }).catch((e) => {
    throw new AiOffline(String(e));
  });
  if (res.status !== 200) throw new AiHttpError(res.status);
  transcriptOf(res.body);
}
