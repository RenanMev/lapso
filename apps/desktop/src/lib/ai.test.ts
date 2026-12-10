import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { classifyRemote } from "./ai";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./db", () => ({}));

const invokeAi = vi.mocked(invoke);
const target = { provider: "custom", baseUrl: "https://teste.invalid/v1", model: "m" };
const now = new Date(2026, 11, 10, 14);

beforeEach(() => {
  invokeAi.mockReset();
});

it("não envia a prévia se o sinal já foi cancelado", async () => {
  await expect(classifyRemote(target, "comprar pão", now, AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(invokeAi).not.toHaveBeenCalled();
});

it("não tenta outro formato quando a resposta chega após o cancelamento", async () => {
  let respond!: (value: { status: number; body: string }) => void;
  invokeAi.mockImplementationOnce(() => new Promise((resolve) => {
    respond = resolve;
  }));

  const controller = new AbortController();
  const preview = classifyRemote(target, "comprar pão", now, controller.signal);
  expect(invokeAi).toHaveBeenCalledTimes(1);

  controller.abort();
  await expect(preview).rejects.toMatchObject({ name: "AbortError" });

  respond({ status: 400, body: "{}" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(invokeAi).toHaveBeenCalledTimes(1);
});
