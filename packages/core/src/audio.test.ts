import { describe, expect, it, vi } from "vitest";
import { ClassifyError } from "./ai";
import { AUDIO_PROVIDERS, listAudioModels, transcriptOf, transcriptionFields } from "./audio";

const models = (...ids: string[]) => vi.fn(async (_: { url: string }) => ({ status: 200, body: JSON.stringify({ data: ids.map((id) => ({ id })) }) }));

describe("listAudioModels", () => {
  it("traz só os modelos que transcrevem um arquivo", async () => {
    const http = models("whisper-large-v3", "gpt-transcribe", "gpt-live-transcribe", "gpt-realtime-whisper", "gpt-6-luna", "tts-1");
    expect(await listAudioModels(http, { provider: "openai", baseUrl: "https://x/v1" })).toEqual(["gpt-transcribe", "whisper-large-v3"]);
  });

  it("no OpenRouter pede a lista de transcrição, sem filtrar pelo nome", async () => {
    const http = models("deepgram/nova-3");
    expect(await listAudioModels(http, { provider: "openrouter", baseUrl: "https://o/v1" })).toEqual(["deepgram/nova-3"]);
    expect(http.mock.calls[0]![0].url).toBe("https://o/v1/models?output_modalities=transcription");
  });

  it("em servidor próprio mostra tudo quando não reconhece nenhum nome", async () => {
    expect(await listAudioModels(models("meu-modelo"), { provider: "local", baseUrl: "http://l/v1" })).toEqual(["meu-modelo"]);
    expect(await listAudioModels(models("meu-modelo"), { provider: "groq", baseUrl: "https://g/v1" })).toEqual([]);
  });
});

it("todo serviço na nuvem já vem com um modelo recomendado", () => {
  for (const p of AUDIO_PROVIDERS.filter((p) => p.kind === "cloud")) {
    expect(p.baseUrl, p.id).toMatch(/^https:/);
    expect(p.recommended.length, p.id).toBeGreaterThan(0);
  }
});

it("transcriptionFields usa o campo de idioma que cada modelo aceita", () => {
  expect(transcriptionFields("whisper-large-v3-turbo")).toEqual({ model: "whisper-large-v3-turbo", language: "pt" });
  expect(transcriptionFields("gpt-transcribe")).toEqual({ model: "gpt-transcribe", "languages[]": "pt" });
});

describe("transcriptOf", () => {
  it("devolve o texto, mesmo vazio", () => {
    expect(transcriptOf('{"text":" pagar o boleto "}')).toBe("pagar o boleto");
    expect(transcriptOf('{"text":""}')).toBe("");
  });

  it.each(["<html>", "{}", '{"text":1}', "null"])("recusa %s", (body) => {
    expect(() => transcriptOf(body)).toThrow(ClassifyError);
  });
});
