import { describe, expect, it } from "vitest";
import {
  type Change,
  type Clock,
  type SyncedItem,
  acknowledge,
  applyChange,
  applyChanges,
  changeSchema,
  emptyItem,
  enqueue,
  joinOnFirstLogin,
  receiveClock,
  tickClock,
  valuesOf,
} from "./sync";

const t0 = Date.UTC(2026, 11, 8, 14, 30);
const min = 60_000;

function change(
  field: string,
  value: unknown,
  device: string,
  ms: number,
  origin: Change["origin"] = "person",
  counter = 0,
): Change {
  return { itemId: "item-1", field, value, clock: { ms, counter }, device, origin };
}

function created(): SyncedItem {
  return applyChanges(emptyItem("item-1"), [
    change("id", "item-1", "celular", t0),
    change("captureId", "cap-1", "celular", t0),
    change("raw", "pagar a academia amanhã", "celular", t0),
    change("createdAt", "2026-12-08T14:30:00.000Z", "celular", t0),
    change("title", "Pagar a academia", "celular", t0),
    change("status", "open", "celular", t0),
    change("date", "2026-12-09", "celular", t0),
  ]);
}

describe("esquema da Alteração", () => {
  it("aceita uma Alteração bem formada", () => {
    const valid = change("title", "Comprar pão", "celular", t0);
    expect(changeSchema.parse(valid)).toEqual(valid);
  });

  it("recusa origem desconhecida, relógio negativo e campo com caractere estranho", () => {
    expect(changeSchema.safeParse({ ...change("title", "x", "celular", t0), origin: "bot" }).success).toBe(false);
    expect(changeSchema.safeParse(change("title", "x", "celular", -1)).success).toBe(false);
    expect(changeSchema.safeParse(change("ti tle", "x", "celular", t0)).success).toBe(false);
  });
});

describe("relógio lógico híbrido", () => {
  it("avança com o tempo físico e conta eventos no mesmo milissegundo", () => {
    const a = tickClock(null, t0);
    expect(a).toEqual({ ms: t0, counter: 0 });
    expect(tickClock(a, t0)).toEqual({ ms: t0, counter: 1 });
    expect(tickClock(a, t0 + 5)).toEqual({ ms: t0 + 5, counter: 0 });
  });

  it("não volta quando o relógio físico atrasa", () => {
    const a: Clock = { ms: t0, counter: 3 };
    expect(tickClock(a, t0 - min)).toEqual({ ms: t0, counter: 4 });
  });

  it("ao receber, fica à frente do relógio remoto", () => {
    const local: Clock = { ms: t0, counter: 0 };
    const remote: Clock = { ms: t0 + min, counter: 2 };
    expect(receiveClock(local, remote, t0)).toEqual({ ms: t0 + min, counter: 3 });
    expect(receiveClock(local, remote, t0 + 2 * min)).toEqual({ ms: t0 + 2 * min, counter: 0 });
  });
});

describe("aplicar Alterações", () => {
  it("em cada campo vence a mais recente, sem depender da ordem de chegada", () => {
    const done = change("status", "done", "celular", t0 + 10 * min);
    const date = change("date", "2026-12-12", "computador", t0 + 5 * min);
    const oldDate = change("date", "2026-12-10", "celular", t0 + 1 * min);

    for (const order of [
      [done, date, oldDate],
      [oldDate, date, done],
      [date, oldDate, done],
    ]) {
      const v = valuesOf(applyChanges(created(), order));
      expect(v.status).toBe("done");
      expect(v.date).toBe("2026-12-12");
      expect(v.title).toBe("Pagar a academia");
    }
  });

  it("desempata pelo contador e depois pelo Aparelho", () => {
    const a = change("title", "Pagar o aluguel", "celular", t0 + min, "person", 1);
    const b = change("title", "Pagar a luz", "computador", t0 + min, "person", 0);
    expect(valuesOf(applyChanges(created(), [a, b])).title).toBe("Pagar o aluguel");
    expect(valuesOf(applyChanges(created(), [b, a])).title).toBe("Pagar o aluguel");

    const c = change("title", "Pagar a luz", "computador", t0 + min, "person", 1);
    expect(valuesOf(applyChanges(created(), [a, c])).title).toBe("Pagar a luz");
    expect(valuesOf(applyChanges(created(), [c, a])).title).toBe("Pagar a luz");
  });

  it("soma o tempo de foco como acréscimo", () => {
    const phone = change("spentSec", 600, "celular", t0 + min);
    const pc = change("spentSec", 1200, "computador", t0 + min);
    expect(valuesOf(applyChanges(created(), [phone, pc])).spentSec).toBe(1800);
  });

  it("não soma duas vezes a mesma Alteração de foco", () => {
    const phone = change("spentSec", 600, "celular", t0 + min);
    expect(valuesOf(applyChanges(created(), [phone, phone])).spentSec).toBe(600);
  });

  it("começa com zero de foco", () => {
    expect(valuesOf(created()).spentSec).toBe(0);
  });

  it("a IA nunca sobrescreve um campo que a pessoa alterou", () => {
    const person = change("date", "2026-12-15", "celular", t0 + min);
    const ai = change("date", "2026-12-20", "computador", t0 + 5 * min, "ai");
    const aiType = change("type", "event", "computador", t0 + 5 * min, "ai");

    for (const order of [
      [person, ai, aiType],
      [ai, aiType, person],
    ]) {
      const v = valuesOf(applyChanges(created(), order));
      expect(v.date).toBe("2026-12-15");
      expect(v.type).toBe("event");
    }
  });

  it("entre Alterações da IA, vence a mais recente", () => {
    const a = change("area", "casa", "computador", t0 + min, "ai");
    const b = change("area", "trabalho", "celular", t0 + 2 * min, "ai");
    expect(valuesOf(applyChanges(emptyItem("item-1"), [b, a])).area).toBe("trabalho");
  });

  it("os campos de criação não mudam depois da criação", () => {
    const item = applyChanges(created(), [
      change("id", "outro", "computador", t0 + min),
      change("captureId", "cap-2", "computador", t0 + min),
      change("raw", "outra frase", "computador", t0 + min),
      change("createdAt", "2026-12-10T10:00:00.000Z", "computador", t0 + min),
    ]);
    const v = valuesOf(item);
    expect(v.id).toBe("item-1");
    expect(v.captureId).toBe("cap-1");
    expect(v.raw).toBe("pagar a academia amanhã");
    expect(v.createdAt).toBe("2026-12-08T14:30:00.000Z");
  });

  it("preserva campos desconhecidos", () => {
    const item = applyChange(created(), change("cor", "azul", "computador", t0 + min));
    expect(valuesOf(item).cor).toBe("azul");
  });

  it("ignora Alterações de outro item", () => {
    const other = { ...change("title", "Outro", "celular", t0 + min), itemId: "item-2" };
    expect(valuesOf(applyChange(created(), other)).title).toBe("Pagar a academia");
  });

  it("não muda o item recebido", () => {
    const before = created();
    const snapshot = JSON.stringify(before);
    applyChange(before, change("title", "Pagar a academia hoje", "celular", t0 + min));
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe("fila de Alterações à espera de internet", () => {
  it("guarda na ordem e tira só as confirmadas", () => {
    const a = change("status", "done", "celular", t0 + min);
    const b = change("spentSec", 600, "celular", t0 + 2 * min);
    const c = change("date", "2026-12-12", "celular", t0 + 3 * min);

    let queue = enqueue([], a);
    queue = enqueue(queue, b);
    queue = enqueue(queue, c);
    expect(queue).toEqual([a, b, c]);

    expect(acknowledge(queue, [a, c])).toEqual([b]);
  });

  it("não enfileira duas vezes a mesma Alteração", () => {
    const a = change("status", "done", "celular", t0 + min);
    expect(enqueue(enqueue([], a), a)).toEqual([a]);
  });
});

describe("junção no primeiro login", () => {
  it("junta os itens dos dois lados, sem perguntar", () => {
    const local = [
      applyChanges(emptyItem("a"), [
        { ...change("title", "Comprar pão", "celular", t0), itemId: "a" },
      ]),
      applyChanges(emptyItem("shared"), [
        { ...change("title", "Ligar para a escola", "celular", t0 + min), itemId: "shared" },
        { ...change("spentSec", 300, "celular", t0 + min), itemId: "shared" },
      ]),
    ];
    const remote = [
      applyChanges(emptyItem("b"), [
        { ...change("title", "Regar as plantas", "computador", t0), itemId: "b" },
      ]),
      applyChanges(emptyItem("shared"), [
        { ...change("title", "Ligar para a escola às 9h", "computador", t0 + 2 * min), itemId: "shared" },
        { ...change("spentSec", 900, "computador", t0 + 2 * min), itemId: "shared" },
      ]),
    ];

    const joined = joinOnFirstLogin(local, remote);
    const byId = new Map(joined.map((item) => [item.id, valuesOf(item)]));

    expect([...byId.keys()].sort()).toEqual(["a", "b", "shared"]);
    expect(byId.get("a")?.title).toBe("Comprar pão");
    expect(byId.get("b")?.title).toBe("Regar as plantas");
    expect(byId.get("shared")?.title).toBe("Ligar para a escola às 9h");
    expect(byId.get("shared")?.spentSec).toBe(1200);
  });
});
