import { toHHMM, type Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { freeSlots, planDay, plannable, suggest, usualDurations, whens, type When } from "./plan";

const at = (hour: number, minute = 0) => new Date(2026, 11, 8, hour, minute);
const today = "2026-12-08";

function item(id: string, overrides: Partial<Item> = {}): Item {
  return {
    id,
    captureId: id,
    raw: id,
    title: id,
    type: "task",
    date: today,
    time: null,
    durationMin: null,
    area: null,
    confidence: 1,
    status: "open",
    inInbox: false,
    aiStatus: "skipped",
    userEdited: false,
    createdAt: "2026-12-01T12:00:00.000Z",
    updatedAt: "2026-12-01T12:00:00.000Z",
    completedAt: null,
    spentSec: 0,
    moment: null,
    leadMin: null,
    afterId: null,
    body: null,
    ...overrides,
  };
}

const slots = (items: Item[], now: Date) => freeSlots(items, now).map((s) => `${toHHMM(s.start)}-${toHHMM(s.end)}`);
const times = (items: Item[], chosen: Item[], now: Date) => planDay(items, chosen, now).placed.map((p) => `${p.time} ${p.item.id}`);

describe("freeSlots", () => {
  it("dia vazio é livre das 8h às 20h", () => {
    expect(slots([], at(6))).toEqual(["08:00-20:00"]);
  });

  it("dia cheio não tem horário livre", () => {
    expect(slots([item("a", { type: "event", time: "08:00", durationMin: 720 })], at(7))).toEqual([]);
  });

  it("no meio do dia começa no próximo quarto de hora", () => {
    expect(slots([], at(14, 21))).toEqual(["14:30-20:00"]);
    expect(slots([], at(14, 30))).toEqual(["14:30-20:00"]);
  });

  it("espera o compromisso em andamento acabar", () => {
    expect(slots([item("a", { type: "event", time: "14:00", durationMin: 60 })], at(14, 21))).toEqual(["15:00-20:00"]);
  });

  it("desvia dos compromissos, inclusive sobrepostos", () => {
    const items = [
      item("c", { time: "19:45" }),
      item("a", { type: "event", time: "10:00", durationMin: 120 }),
      item("b", { type: "reminder", time: "11:00" }),
    ];
    expect(slots(items, at(8))).toEqual(["08:00-10:00", "12:00-19:45"]);
  });

  it("ignora Inbox, notas, concluídos e outros dias", () => {
    const items = [
      item("a", { time: "10:00", inInbox: true }),
      item("b", { time: "11:00", type: "note" }),
      item("c", { time: "12:00", status: "done" }),
      item("d", { time: "13:00", date: "2026-12-09" }),
    ];
    expect(slots(items, at(8))).toEqual(["08:00-20:00"]);
  });

  it("depois das 20h não sobra nada, mesmo com compromisso à frente", () => {
    expect(slots([item("a", { type: "event", time: "21:00" })], at(20, 30))).toEqual([]);
  });
});

describe("plannable", () => {
  it("lista as tarefas sem horário e as que ficaram para trás", () => {
    const items = [
      item("sem-hora"),
      item("ontem", { date: "2026-12-07", time: "09:00" }),
      item("passou", { time: "09:00" }),
      item("marcada", { time: "18:00" }),
      item("evento", { type: "event" }),
      item("amanha", { date: "2026-12-09" }),
      item("inbox", { date: null, inInbox: true }),
      item("feita", { status: "done" }),
    ];
    expect(plannable(items, at(14)).map((i) => i.id).sort()).toEqual(["ontem", "passou", "sem-hora"]);
  });
});

describe("planDay", () => {
  it("encaixa na ordem, no primeiro horário em que cabe", () => {
    const call = item("call", { type: "event", time: "15:00", durationMin: 60 });
    const longa = item("longa", { durationMin: 60 });
    const curta = item("curta");
    const items = [call, longa, curta];
    expect(times(items, [longa, curta], at(14, 21))).toEqual(["16:15 longa", "14:30 curta"]);
    expect(planDay(items, [longa, curta], at(14, 21))).toMatchObject({ usedMin: 90, freeMin: 255, unfit: [] });
  });

  it("separa o que não cabe, sem parar de encaixar o resto", () => {
    const longa = item("longa", { durationMin: 120 });
    const curta = item("curta");
    const plan = planDay([longa, curta], [longa, curta], at(19));
    expect(plan.unfit).toEqual([longa]);
    expect(plan.placed).toMatchObject([{ item: curta, time: "19:00", min: 30 }]);
  });

  it("nada marcado não encaixa nada", () => {
    expect(planDay([item("a")], [], at(8))).toEqual({ placed: [], unfit: [], usedMin: 0, freeMin: 720 });
  });
});

describe("respiro", () => {
  const call = item("call", { type: "event", time: "18:00", durationMin: 60 });

  it("depois de evento conta no que cabe, e só ao planejar", () => {
    const tarefa = item("tarefa", { durationMin: 60 });
    expect(planDay([call, tarefa], [tarefa], at(18)).unfit).toEqual([tarefa]);
    expect(slots([call], at(18))).toEqual(["19:00-20:00"]);
  });

  it("não vale depois de tarefa", () => {
    const marcada = item("marcada", { time: "18:00", durationMin: 60 });
    const tarefa = item("tarefa", { durationMin: 60 });
    expect(times([marcada, tarefa], [tarefa], at(18))).toEqual(["19:00 tarefa"]);
  });
});

describe("usualDurations", () => {
  const done = (title: string, min: number, durationMin: number | null = null) => ({ title, spentSec: min * 60, durationMin });
  const map = (...list: Array<ReturnType<typeof done>>) => [...usualDurations(list)];

  it("precisa de duas vezes, sem diferenciar maiúsculas e acentos", () => {
    expect(map(done("Estudar inglês", 50))).toEqual([]);
    expect(map(done("Estudar inglês", 50), done("estudar  INGLES", 40))).toEqual([["estudar ingles", { min: 45, measured: true }]]);
  });

  it("usa as três últimas, e nunca menos de 5 minutos", () => {
    expect(map(done("a", 30), done("a", 30), done("a", 30), done("a", 300))).toEqual([["a", { min: 30, measured: true }]]);
    expect(map(done("a", 1), done("a", 1))).toEqual([["a", { min: 5, measured: true }]]);
  });

  it("a duração guardada no fim do foco vale mais", () => {
    expect(map(done("a", 41, 40), done("a", 90), done("a", 90))).toEqual([["a", { min: 40, measured: false }]]);
  });

  it("a duração prevista que não se confirmou não vira regra", () => {
    expect(map(done("a", 60, 30), done("a", 60, 30))).toEqual([["a", { min: 60, measured: true }]]);
  });

  it("muda o encaixe, menos quando a tarefa já diz quanto leva", () => {
    const usual = usualDurations([done("a", 90), done("a", 90)]);
    const livre = item("1", { title: "A" });
    const dita = item("2", { title: "a", durationMin: 15 });
    expect(planDay([livre, dita], [livre, dita], at(9), usual).placed.map((p) => [p.time, p.min])).toEqual([["09:00", 90], ["10:30", 15]]);
  });
});

describe("suggest", () => {
  const ids = (items: Item[], now: Date) => suggest(items, now, new Map()).map((i) => i.id);

  it("marca as três primeiras que cabem", () => {
    const items = [item("a"), item("enorme", { durationMin: 900 }), item("b"), item("c"), item("d")];
    expect(ids(items, at(9))).toEqual(["a", "b", "c"]);
  });

  it("dia cheio ou vazio não sugere nada", () => {
    expect(ids([item("a"), item("e", { type: "event", time: "08:00", durationMin: 720 })], at(8))).toEqual([]);
    expect(ids([], at(8))).toEqual([]);
  });
});

describe("quando", () => {
  const call = item("call", { type: "event", time: "10:00", durationMin: 60 });
  const a = item("a");
  const b = item("b");
  const placed = (chosen: Item[], when: (i: Item) => When, others: Item[] = []) =>
    planDay([call, ...others, ...chosen], chosen, at(8), new Map(), when).placed.map((p) => `${p.start} ${p.time} ${p.item.id}`);
  const free = { moment: null, afterId: null };
  const afterCall = { moment: "depois de call", afterId: "call" };
  const lunch = { moment: "depois do almoço", afterId: null };

  it("depois do evento, com o respiro, antes de encaixar o resto", () => {
    expect(placed([a, b], (i) => (i === b ? afterCall : free))).toEqual(["11:15 11:15 b", "08:00 08:00 a"]);
    expect(placed([a, b], () => afterCall)).toEqual(["11:15 11:15 a", "11:45 11:45 b"]);
  });

  it("o momento conta no que cabe, mas não ganha hora", () => {
    expect(placed([a, b], (i) => (i === b ? lunch : free))).toEqual(["13:00 null b", "08:00 08:00 a"]);
    const cheio = item("cheio", { type: "event", time: "12:00", durationMin: 480 });
    const plan = planDay([call, cheio, a], [a], at(8), new Map(), () => lunch);
    expect(plan.unfit).toEqual([a]);
  });

  it("quem tem lugar marcado não apaga o horário livre que vem antes", () => {
    const longa = item("longa", { durationMin: 120 });
    expect(placed([longa, a], (i) => (i === a ? lunch : free))).toEqual(["13:00 null a", "08:00 08:00 longa"]);
  });

  it("oferece os eventos de hoje e o momento que a tarefa já tem", () => {
    const noite = item("noite", { moment: "antes de dormir" });
    expect(whens(noite, [call, noite], at(8)).map((w) => w.moment)).toEqual([null, "depois de call", "depois do almoço", "antes de dormir"]);
    expect(planDay([noite], [noite], at(8)).placed).toMatchObject([{ time: null, moment: "antes de dormir" }]);
  });
});
