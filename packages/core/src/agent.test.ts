import { describe, expect, it, vi } from "vitest";
import { MAX_CALLS, runAgent } from "./agent";
import type { AiHttpRequest } from "./ai";

const tools = [{ name: "buscar_itens", description: "lista", parameters: { type: "object", properties: {} } }];
const ok = (body: object) => ({ status: 200, body: JSON.stringify(body) });
const bodyOf = (r: AiHttpRequest) => JSON.parse(r.body!);
const ask = { system: "sistema", turns: [{ role: "user" as const, text: "joga o relatório pra amanhã" }], tools };

describe("runAgent", () => {
  it("na OpenAI, roda a ferramenta, devolve o resultado e termina com o texto", async () => {
    const http = vi.fn(async (r: AiHttpRequest) =>
      bodyOf(r).messages.length === 2
        ? ok({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "buscar_itens", arguments: '{"texto":"relatório"}' } }] } }] })
        : ok({ choices: [{ message: { role: "assistant", content: " Feito. " } }] }),
    );
    const run = vi.fn(async () => "i1 | tarefa | Relatório");
    expect(await runAgent(http, { provider: "openai", baseUrl: "https://o/v1", model: "gpt-6-luna" }, { ...ask, run })).toBe("Feito.");
    expect(run).toHaveBeenCalledWith("buscar_itens", { texto: "relatório" });
    const last = bodyOf(http.mock.calls[1]![0]);
    expect(last.reasoning_effort).toBe("none");
    expect(last.tools[0].function.name).toBe("buscar_itens");
    expect(last.messages.at(-1)).toEqual({ role: "tool", tool_call_id: "c1", content: "i1 | tarefa | Relatório" });
  });

  it("na Anthropic, devolve tool_result na vez da pessoa", async () => {
    const http = vi.fn(async (r: AiHttpRequest) =>
      bodyOf(r).messages.length === 1
        ? ok({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "buscar_itens", input: {} }] })
        : ok({ stop_reason: "end_turn", content: [{ type: "text", text: "Pronto." }] }),
    );
    const out = await runAgent(http, { provider: "anthropic", baseUrl: "https://a/v1", model: "claude-haiku-5-5" }, { ...ask, run: async () => "nada" });
    expect(out).toBe("Pronto.");
    const last = bodyOf(http.mock.calls[1]![0]);
    expect(last.system).toBe("sistema");
    expect(last.tools[0].input_schema).toEqual(tools[0]!.parameters);
    expect(last.messages.at(-1)).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "nada" }] });
  });

  it("para depois de poucas chamadas", async () => {
    const loop = ok({ choices: [{ message: { tool_calls: [{ id: "c", function: { name: "buscar_itens", arguments: "{}" } }] } }] });
    const http = vi.fn(async () => loop);
    await expect(runAgent(http, { provider: "groq", baseUrl: "https://g/v1", model: "m" }, { ...ask, run: async () => "x" })).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(MAX_CALLS);
  });
});
