/** Conversa com ferramentas: a IA pede, o app executa, e a resposta volta para ela. */
import { AiHttpError, ClassifyError, isBigModel, lessThinking, send, type AiHttp, type AiTarget } from "./ai";

export interface AgentTool {
  name: string;
  description: string;
  /** JSON Schema dos argumentos. */
  parameters: object;
}

export interface Turn {
  role: "user" | "assistant";
  text: string;
}

export interface AgentRequest {
  system: string;
  turns: Turn[];
  tools: AgentTool[];
  run: (name: string, args: Record<string, unknown>) => Promise<string>;
}

/** Cada pedido usa no máximo isto de chamadas à IA. */
export const MAX_CALLS = 5;

const args = (text: string): Record<string, unknown> => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return {};
  }
};

export async function runAgent(http: AiHttp, t: AiTarget, { system, turns, tools, run }: AgentRequest): Promise<string> {
  const anthropic = t.provider === "anthropic";
  const messages: object[] = anthropic
    ? turns.map((m) => ({ role: m.role, content: m.text }))
    : [{ role: "system", content: system }, ...turns.map((m) => ({ role: m.role, content: m.text }))];
  const less = isBigModel(t.model) ? undefined : lessThinking(t.provider);

  for (let call = 0; call < MAX_CALLS; call++) {
    const post = (extra: object) => send(http, t, anthropic ? "/messages" : "/chat/completions", { ...body, ...extra });
    const body = anthropic
      ? { model: t.model, max_tokens: 4096, system, messages, output_config: { effort: "low" },
          tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })) }
      : { model: t.model, messages,
          tools: tools.map(({ name, description, parameters }) => ({ type: "function", function: { name, description, parameters } })) };
    let res = await post(anthropic ? {} : (less ?? {}));
    // Nem todo modelo aceita desligar o raciocínio.
    if (res.status === 400 && less && !anthropic) res = await post({});
    if (res.status !== 200) throw new AiHttpError(res.status);
    const r = JSON.parse(res.body);

    if (anthropic) {
      const uses = (r.content ?? []).filter((c: { type: string }) => c.type === "tool_use");
      if (!uses.length) return (r.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();
      messages.push({ role: "assistant", content: r.content });
      const results = [];
      for (const u of uses) results.push({ type: "tool_result", tool_use_id: u.id, content: await run(u.name, u.input ?? {}) });
      messages.push({ role: "user", content: results });
    } else {
      const message = r.choices?.[0]?.message ?? {};
      if (!message.tool_calls?.length) return String(message.content ?? "").trim();
      messages.push(message);
      for (const c of message.tool_calls) {
        messages.push({ role: "tool", tool_call_id: c.id, content: await run(c.function?.name, args(c.function?.arguments)) });
      }
    }
  }
  throw new ClassifyError("too many calls");
}
