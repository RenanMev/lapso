import type { Change } from "@lapso/core";
import { describe, expect, it } from "vitest";
import {
  API_PATHS,
  DEVICE_HEADER,
  ERROR_CODES,
  IDEMPOTENCY_KEY_HEADER,
  MAX_CHANGES_PER_PUSH,
  aiUsageSchema,
  chatEventSchema,
  chatRequestSchema,
  checkoutResponseSchema,
  classifyRequestSchema,
  classifyResponseSchema,
  deleteMeRequestSchema,
  devicesResponseSchema,
  errorBodySchema,
  idempotencyKeySchema,
  meResponseSchema,
  pullQuerySchema,
  pullResponseSchema,
  pushRequestSchema,
  pushResponseSchema,
  registerDeviceRequestSchema,
  subscriptionSchema,
  ticketResponseSchema,
  wsMessageSchema,
} from "./index";

const deviceId = "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60";
const otherDeviceId = "0a9b8c7d-6e5f-4a3b-8c1d-2e3f4a5b6c7d";

function change(field: string, value: unknown): Change {
  return {
    itemId: "item-1",
    field,
    value,
    clock: { ms: Date.UTC(2026, 11, 8, 14, 30), counter: 0 },
    device: deviceId,
    origin: "person",
  };
}

describe("Sincronização", () => {
  it("envia de 1 a 500 Alterações", () => {
    const one = { changes: [change("title", "Regar as plantas")] };
    expect(pushRequestSchema.parse(one)).toEqual(one);
    expect(pushRequestSchema.safeParse({ changes: [] }).success).toBe(false);
    const tooMany = Array.from({ length: MAX_CHANGES_PER_PUSH + 1 }, (_, i) => change("title", `t${i}`));
    expect(pushRequestSchema.safeParse({ changes: tooMany }).success).toBe(false);
  });

  it("responde o número de sequência e o que foi recusado", () => {
    const res = { seq: 1843, rejected: [{ itemId: "item-1", field: "raw", reason: "immutable" }] };
    expect(pushResponseSchema.parse(res)).toEqual(res);
  });

  it("lê o pedido de recebimento da query, com limite padrão de 500", () => {
    expect(pullQuerySchema.parse({ since: "1800" })).toEqual({ since: 1800, limit: 500 });
    expect(pullQuerySchema.parse({ since: "0", limit: "50" })).toEqual({ since: 0, limit: 50 });
    expect(pullQuerySchema.safeParse({ since: "-1" }).success).toBe(false);
    expect(pullQuerySchema.safeParse({ since: "0", limit: "501" }).success).toBe(false);
  });

  it("recebe Alterações com o número de sequência de cada uma", () => {
    const res = {
      changes: [{ ...change("date", "2026-12-19"), seq: 1801 }],
      nextSeq: 1843,
      hasMore: false,
    };
    expect(pullResponseSchema.parse(res)).toEqual(res);
    expect(pullResponseSchema.safeParse({ ...res, changes: [change("date", "2026-12-19")] }).success).toBe(false);
  });

  it("entrega um bilhete com validade para abrir o WebSocket", () => {
    const res = { ticket: "bilhete-ficticio", expiresAt: "2026-12-18T12:01:00Z" };
    expect(ticketResponseSchema.parse(res)).toEqual(res);
  });

  it("o WebSocket só avisa que há novidades ou pinga, sem dados", () => {
    expect(wsMessageSchema.parse({ type: "changes", seq: 1843 })).toEqual({ type: "changes", seq: 1843 });
    expect(wsMessageSchema.parse({ type: "ping" })).toEqual({ type: "ping" });
    expect(wsMessageSchema.safeParse({ type: "item", value: "x" }).success).toBe(false);
  });
});

describe("Conta e Aparelhos", () => {
  const subscription = { status: "active", renews: true, currentPeriodEnd: "2027-01-18T00:00:00Z" };
  const aiUsage = { used: 120, limit: 1000, resetsAt: "2027-01-01T00:00:00Z" };

  it("/v1/me traz a Conta, a Assinatura e o uso da IA", () => {
    const me = {
      account: { id: "conta-1", email: "pessoa@exemplo.com", emailVerified: true },
      subscription,
      aiUsage,
    };
    expect(meResponseSchema.parse(me)).toEqual(me);
  });

  it("apagar a Conta exige a senha", () => {
    expect(deleteMeRequestSchema.safeParse({}).success).toBe(false);
    expect(deleteMeRequestSchema.parse({ password: "senha-ficticia" })).toEqual({ password: "senha-ficticia" });
  });

  it("registra um Aparelho pelo id gerado no app", () => {
    const req = { id: deviceId, name: "Computador" };
    expect(registerDeviceRequestSchema.parse(req)).toEqual(req);
    expect(registerDeviceRequestSchema.safeParse({ id: "nao-e-uuid", name: "Computador" }).success).toBe(false);
    expect(registerDeviceRequestSchema.safeParse({ id: deviceId, name: "" }).success).toBe(false);
  });

  it("lista os Aparelhos conectados, marcando o atual", () => {
    const res = {
      devices: [
        { id: deviceId, name: "Computador", lastSeen: "2026-12-18T12:00:00Z", current: true },
        { id: otherDeviceId, name: "iPhone", lastSeen: "2026-12-17T08:00:00Z", current: false },
      ],
    };
    expect(devicesResponseSchema.parse(res)).toEqual(res);
  });
});

describe("IA do Lapso", () => {
  it("classifica uma frase de até 2.000 caracteres", () => {
    const req = { text: "dentista quinta às 15h", now: "2026-12-18T09:00" };
    expect(classifyRequestSchema.parse(req)).toEqual(req);
    expect(classifyRequestSchema.safeParse({ ...req, text: "a".repeat(2001) }).success).toBe(false);
  });

  it("a classificação responde no esquema de @lapso/core", () => {
    const res = {
      items: [
        {
          type: "event",
          title: "Dentista",
          date: "2026-12-24",
          time: "15:00",
          durationMin: null,
          moment: null,
          leadMin: null,
          area: "pessoal",
          confidence: 0.9,
        },
      ],
    };
    expect(classifyResponseSchema.parse(res)).toEqual(res);
  });

  it("a conversa aceita até 20 mensagens e 8.000 caracteres", () => {
    const turn = { role: "user", text: "o que tenho hoje?" };
    expect(chatRequestSchema.parse({ turns: [turn] })).toEqual({ turns: [turn] });
    expect(chatRequestSchema.safeParse({ turns: [] }).success).toBe(false);
    expect(chatRequestSchema.safeParse({ turns: Array(21).fill(turn) }).success).toBe(false);
    const long = { role: "user", text: "a".repeat(4001) };
    expect(chatRequestSchema.safeParse({ turns: [long, long] }).success).toBe(false);
  });

  it("a conversa chega em eventos de texto, fim ou erro", () => {
    expect(chatEventSchema.parse({ type: "text", text: "Você tem" })).toEqual({ type: "text", text: "Você tem" });
    expect(chatEventSchema.parse({ type: "done" })).toEqual({ type: "done" });
    const error = { type: "error", error: { code: "quota_exhausted", message: "Acabou a cota do mês." } };
    expect(chatEventSchema.parse(error)).toEqual(error);
  });

  it("o uso diz quanto foi gasto, o limite e quando zera", () => {
    const usage = { used: 0, limit: 1000, resetsAt: "2027-01-01T00:00:00Z" };
    expect(aiUsageSchema.parse(usage)).toEqual(usage);
    expect(aiUsageSchema.safeParse({ ...usage, used: -1 }).success).toBe(false);
  });
});

describe("Assinatura", () => {
  it("o estado vai de nenhuma a cancelada", () => {
    for (const status of ["none", "pending", "active", "past_due", "canceled"]) {
      expect(subscriptionSchema.safeParse({ status, renews: false, currentPeriodEnd: null }).success).toBe(true);
    }
    expect(subscriptionSchema.safeParse({ status: "trial", renews: false, currentPeriodEnd: null }).success).toBe(false);
  });

  it("o checkout devolve o link de pagamento", () => {
    const res = { url: "https://pagamento.exemplo.com/checkout/abc" };
    expect(checkoutResponseSchema.parse(res)).toEqual(res);
    expect(checkoutResponseSchema.safeParse({ url: "não é link" }).success).toBe(false);
  });
});

describe("erros e cabeçalhos", () => {
  it("o erro padrão tem código estável e mensagem", () => {
    const body = { error: { code: "subscription_required", message: "A IA do Lapso precisa de uma Assinatura." } };
    expect(errorBodySchema.parse(body)).toEqual(body);
    expect(errorBodySchema.safeParse({ error: { code: "qualquer_coisa", message: "x" } }).success).toBe(false);
  });

  it("os códigos cobrem as recusas que o app trata", () => {
    expect(ERROR_CODES).toEqual(
      expect.arrayContaining([
        "subscription_required",
        "too_many_requests",
        "quota_exhausted",
        "payload_too_large",
        "idempotency_mismatch",
        "request_in_progress",
      ]),
    );
  });

  it("a chave de idempotência é um UUID no cabeçalho Idempotency-Key", () => {
    expect(IDEMPOTENCY_KEY_HEADER).toBe("Idempotency-Key");
    expect(DEVICE_HEADER).toBe("X-Lapso-Device");
    expect(idempotencyKeySchema.safeParse(deviceId).success).toBe(true);
    expect(idempotencyKeySchema.safeParse("prefixo_123").success).toBe(false);
  });

  it("os caminhos ficam todos sob /v1", () => {
    for (const path of Object.values(API_PATHS)) expect(path.startsWith("/v1/")).toBe(true);
  });
});
