import { describe, expect, it } from "vitest";
import { toHHMM } from "./dates";
import { freeSlots } from "./freeSlots";
import type { Item } from "./types";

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

const slots = (items: Item[], now: Date, restMin?: number) =>
  freeSlots(items, now, restMin).map((s) => `${toHHMM(s.start)}-${toHHMM(s.end)}`);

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

  it("dá um respiro só depois de eventos", () => {
    const items = [
      item("a", { type: "event", time: "10:00", durationMin: 60 }),
      item("b", { time: "14:00", durationMin: 60 }),
    ];
    expect(slots(items, at(8), 15)).toEqual(["08:00-10:00", "11:15-14:00", "15:00-20:00"]);
  });
});
