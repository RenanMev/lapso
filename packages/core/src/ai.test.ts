import { describe, expect, it, vi } from "vitest";
import { AI_PROVIDERS, CHEAPEST, classifyWithAi, isBigModel, listAiModels, parseAiItems, sanitize, type AiHttpRequest } from "./ai";

const req = { text: "oi", now: "2026-12-10T14:00" };
const content = '{"items":[{"type":"note","title":"Oi","confidence":1}]}';
const openAi = { status: 200, body: JSON.stringify({ choices: [{ message: { content } }] }) };
const anthropic = { status: 200, body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: content }] }) };
const bodyOf = (r: AiHttpRequest) => JSON.parse(r.body!);

describe("sanitize", () => {
  it("descarta formatos inválidos e itens sem título", () => {
    const out = sanitize([
      { type: "event", title: " Reunião ", date: "amanhã", time: "3pm", durationMin: -5, moment: " ", leadMin: -3, area: null, confidence: 1.4 },
      { type: "task", title: "  ", date: null, time: null, durationMin: null, moment: null, leadMin: null, area: null, confidence: 0.9 },
    ]);
    expect(out).toEqual([
      { type: "event", title: "Reunião", date: null, time: null, durationMin: null, moment: null, leadMin: null, area: null, confidence: 1 },
    ]);
  });
});

it("sanitize conserta a hora sem zero e recusa dia que não existe", () => {
  const item = { type: "event", title: "Call", durationMin: null, moment: null, leadMin: null, area: null, confidence: 1 } as const;
  const out = sanitize([
    { ...item, date: "2026-12-11", time: "9:00" },
    { ...item, date: "2026-02-31", time: "15:30:00" },
  ]);
  expect(out.map((i) => [i.date, i.time])).toEqual([["2026-12-11", "09:00"], [null, "15:30"]]);
});

describe("isBigModel", () => {
  it("não reclama de nenhum recomendado", () => {
    expect(AI_PROVIDERS.flatMap((p) => p.recommended).filter(isBigModel)).toEqual([]);
    expect(CHEAPEST.map((t) => t.model).filter(isBigModel)).toEqual([]);
  });
  it.each(["gpt-6.2-sol", "gpt-5.5", "gpt-5.5-2026-04-23", "openai/gpt-6.1-terra", "claude-opus-5-5", "gemini-3.1-pro-preview", "openai/gpt-oss-120b", "grok-4.7", "grok-4.20-0309-reasoning", "gpt-4o", "moonshotai/kimi-k3"])(
    "%s é grande",
    (m) => expect(isBigModel(m)).toBe(true),
  );
  it.each(["gpt-5.4-nano", "gpt-4o-mini", "gemini-3.8-flash", "qwen/qwen3.8-27b", "llama3.2:3b", "gemma-4-31b-it"])("%s não é", (m) =>
    expect(isBigModel(m)).toBe(false),
  );
});

describe("parseAiItems", () => {
  const item = '{"type":"task","title":"Pagar","date":"2026-12-11"}';
  it.each([
    ["puro", `{"items":[${item}]}`],
    ["em bloco de código", "```json\n" + `{"items":[${item}]}` + "\n```"],
    ["depois do raciocínio", `<think>{hmm}</think>{"items":[${item}]}`],
  ])("lê JSON %s", (_, text) => {
    expect(parseAiItems(text)).toEqual([
      { type: "task", title: "Pagar", date: "2026-12-11", time: null, durationMin: null, moment: null, leadMin: null, area: null, confidence: 0.5 },
    ]);
  });
  it("aceita número como texto", () => {
    const out = parseAiItems('{"items":[{"type":"event","title":"b","durationMin":"60","confidence":"0.9"}]}');
    expect(out[0]).toMatchObject({ durationMin: 60, confidence: 0.9 });
  });

  it.each(['{"type":"xx","title":"a"}', '{"type":"task","title":"  "}'])(
    "recusa a resposta inteira se um dos itens é inválido: %s",
    (invalid) => expect(() => parseAiItems(`{"items":[${item},${invalid}]}`)).toThrow("unparsed"),
  );
  it.each(["", "não sei", "{quebrado}", '{"outra":1}', '{"items":[{"type":"xx","title":"a"}]}'])("recusa %j", (t) =>
    expect(() => parseAiItems(t)).toThrow("unparsed"),
  );
});

describe("classifyWithAi", () => {
  it("usa o formato da OpenAI, recua para um JSON mais simples e lembra disso", async () => {
    const http = vi.fn(async (r: AiHttpRequest) =>
      bodyOf(r).response_format?.type === "json_schema" ? { status: 400, body: "{}" } : openAi,
    );
    const target = { provider: "mistral", baseUrl: "https://x/v1", model: "m" };
    expect((await classifyWithAi(http, target, req))[0]!.title).toBe("Oi");
    await classifyWithAi(http, target, req);
    expect(http.mock.calls.map(([r]) => bodyOf(r).response_format.type)).toEqual(["json_schema", "json_object", "json_object"]);
    expect(http.mock.calls[0]![0]).toMatchObject({ url: "https://x/v1/chat/completions", auth: "bearer" });
  });

  it("desliga o raciocínio do modelo pequeno, e segue sem isso se ele recusar", async () => {
    const http = vi.fn(async (r: AiHttpRequest) => (bodyOf(r).reasoning_effort ? { status: 400, body: "{}" } : openAi));
    const ask = (model: string) => classifyWithAi(http, { provider: "openai", baseUrl: "https://r/v1", model }, req);
    await ask("gpt-6-luna");
    await ask("gpt-6-luna");
    await ask("gpt-6.2-sol");
    expect(http.mock.calls.map(([r]) => [bodyOf(r).model, bodyOf(r).reasoning_effort, bodyOf(r).response_format.type])).toEqual([
      ["gpt-6-luna", "none", "json_schema"],
      ["gpt-6-luna", undefined, "json_schema"],
      ["gpt-6-luna", undefined, "json_schema"],
      ["gpt-6.2-sol", undefined, "json_schema"],
    ]);
  });

  it("usa o formato da Anthropic", async () => {
    const http = vi.fn(async (_: AiHttpRequest) => anthropic);
    const out = await classifyWithAi(http, { provider: "anthropic", baseUrl: "https://a/v1", model: "m" }, req);
    expect(out[0]!.title).toBe("Oi");
    const r = http.mock.calls[0]![0];
    expect(r).toMatchObject({ url: "https://a/v1/messages", auth: "x-api-key", headers: { "anthropic-version": "2023-06-01" } });
    expect(bodyOf(r).output_config.format.type).toBe("json_schema");
  });

  it("hora sem dia é hoje, como no parser local", async () => {
    const items = JSON.stringify({ items: [{ type: "event", title: "Call", time: "15:00", confidence: 1 }] });
    const http = async () => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content: items } }] }) });
    const out = await classifyWithAi(http, { provider: "groq", baseUrl: "https://hora", model: "m" }, req);
    expect(out).toMatchObject([{ date: "2026-12-10", time: "15:00" }]);
  });

  it.each([400, 401, 429, 500])("erro %i aparece com o status", async (status) => {
    const target = { provider: "groq", baseUrl: `https://e${status}`, model: "m" };
    await expect(classifyWithAi(async () => ({ status, body: "" }), target, req)).rejects.toMatchObject({ status });
  });

  it("não envia texto grande demais", async () => {
    const http = vi.fn(async () => openAi);
    const target = { provider: "groq", baseUrl: "https://grande", model: "m" };
    await expect(classifyWithAi(http, target, { ...req, text: "a".repeat(4001) })).rejects.toThrow("invalid");
    expect(http).not.toHaveBeenCalled();
  });

  it("resposta que não é JSON não serve", async () => {
    const target = { provider: "groq", baseUrl: "https://html", model: "m" };
    await expect(classifyWithAi(async () => ({ status: 200, body: "<html>" }), target, req)).rejects.toThrow("unparsed");
  });
});

it("listAiModels traz só modelos de texto", async () => {
  const body = JSON.stringify({ data: [{ id: "models/b" }, { id: "text-embedding-3" }, { id: "a" }] });
  expect(await listAiModels(async () => ({ status: 200, body }), { provider: "gemini", baseUrl: "https://g" })).toEqual(["a", "b"]);
});
