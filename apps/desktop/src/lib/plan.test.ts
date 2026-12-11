import { toHHMM, type Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { freeSlots, planDay, plannable } from "./plan";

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
    expect(times(items, [longa, curta], at(14, 21))).toEqual(["16:00 longa", "14:30 curta"]);
    expect(planDay(items, [longa, curta], at(14, 21))).toMatchObject({ usedMin: 90, freeMin: 270, unfit: [] });
  });

  it("separa o que não cabe, sem parar de encaixar o resto", () => {
    const longa = item("longa", { durationMin: 120 });
    const curta = item("curta");
    const plan = planDay([longa, curta], [longa, curta], at(19));
    expect(plan.unfit).toEqual([longa]);
    expect(plan.placed).toEqual([{ item: curta, time: "19:00" }]);
  });

  it("nada marcado não encaixa nada", () => {
    expect(planDay([item("a")], [], at(8))).toEqual({ placed: [], unfit: [], usedMin: 0, freeMin: 720 });
  });
});
