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
  await expect(classifyRemote([target], "comprar pão", now, AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(invokeAi).not.toHaveBeenCalled();
});

it.each(["o pedido é interrompido", "a resposta chega depois"])("cancelar não tenta outro formato quando %s", async (outcome) => {
  let respond!: (value: { status: number; body: string }) => void;
  let fail!: (reason: string) => void;
  invokeAi.mockImplementationOnce(() => new Promise((resolve, reject) => {
    respond = resolve;
    fail = reject;
  }));

  const controller = new AbortController();
  const preview = classifyRemote([target], "comprar pão", now, controller.signal);
  controller.abort();
  if (outcome === "o pedido é interrompido") fail("cancelled");
  else respond({ status: 400, body: "{}" });

  await expect(preview).rejects.toMatchObject({ name: "AbortError" });
  expect(invokeAi.mock.calls.map(([command]) => command)).toEqual(["ai_request", "cancel_ai_request"]);
});
