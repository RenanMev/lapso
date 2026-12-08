import Fastify from "fastify";
import cors from "@fastify/cors";
import Anthropic from "@anthropic-ai/sdk";
import { classifyRequestSchema } from "@lapso/core";
import { classify, ClassifyError, CLASSIFY_MODEL } from "./classify";

const token = process.env.LAPSO_API_TOKEN;
if (!token) {
  console.warn("LAPSO_API_TOKEN não definido: o servidor aceita qualquer requisição. Use só em desenvolvimento.");
}

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

// O app desktop roda num WebView com origem própria (tauri://localhost, http://tauri.localhost).
await app.register(cors, { origin: true, methods: ["GET", "POST"] });

app.addHook("onRequest", async (req, reply) => {
  if (!token || req.method === "OPTIONS" || req.url === "/health") return;
  if (req.headers.authorization !== `Bearer ${token}`) {
    return reply.code(401).send({ error: "unauthorized" });
  }
});

app.get("/health", async () => ({ ok: true, model: CLASSIFY_MODEL }));

app.post("/v1/classify", async (req, reply) => {
  const body = classifyRequestSchema.safeParse(req.body);
  if (!body.success) return reply.code(400).send({ error: "invalid_request", issues: body.error.issues });

  try {
    const items = await classify(body.data);
    // O texto da pessoa não vai pro log, só o tamanho.
    req.log.info({ chars: body.data.text.length, items: items.length }, "classified");
    return { items };
  } catch (err) {
    if (err instanceof ClassifyError) {
      req.log.warn({ reason: err.message }, "classify failed");
      return reply.code(422).send({ error: err.message });
    }
    if (err instanceof Anthropic.RateLimitError) return reply.code(429).send({ error: "rate_limited" });
    if (err instanceof Anthropic.AuthenticationError) {
      req.log.error("credencial da Anthropic inválida");
      return reply.code(502).send({ error: "upstream_auth" });
    }
    if (err instanceof Anthropic.APIError) {
      req.log.error({ status: err.status }, "anthropic error");
      return reply.code(502).send({ error: "upstream" });
    }
    if (err instanceof Anthropic.AnthropicError) {
      // Ex.: nenhuma credencial configurada no servidor.
      req.log.error({ msg: err.message }, "anthropic client error");
      return reply.code(502).send({ error: "upstream_config" });
    }
    throw err;
  }
});

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
await app.listen({ port, host });
