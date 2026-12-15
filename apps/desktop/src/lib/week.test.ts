import { addDays, toISODate, type Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { busyMin, relief } from "./week";

const thursday = new Date(2026, 11, 10, 14);
const day = (offset: number) => toISODate(addDays(thursday, offset));

const item = (id: string, offset: number, overrides: Partial<Item> = {}): Item => ({
  id,
  captureId: id,
  raw: id,
  title: id,
  type: "task",
  date: day(offset),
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
});

const event = (id: string, offset: number, durationMin: number) => item(id, offset, { type: "event", time: "09:00", durationMin });

const move = (items: Item[], ignored: string[] = []) => {
  const r = relief(items, thursday, new Set(ignored));
  return r && `${r.item.id}: ${r.from.slice(8)} > ${r.to.slice(8)}`;
};

it("busyMin soma as durações e assume a padrão nas demais", () => {
  const items = [
    item("a", 1, { durationMin: 45 }),
    item("b", 1),
    item("c", 1, { type: "event", time: "10:00" }),
    item("inbox", 1, { inInbox: true }),
    item("nota", 1, { type: "note" }),
    item("feita", 1, { status: "done" }),
    item("outro", 2),
  ];
  expect(busyMin(items, day(1))).toBe(45 + 30 + 60);
  expect(busyMin(items, day(3))).toBe(0);
});

describe("relief", () => {
  it("só aparece quando o dia passa do limite", () => {
    expect(move([event("e", 1, 450), item("a", 1)])).toBeNull();
    expect(move([event("e", 1, 451), item("a", 1)])).toBe("a: 11 > 12");
  });

  it("nunca sugere evento nem lembrete", () => {
    expect(move([event("e", 1, 600), item("r", 1, { type: "reminder" })])).toBeNull();
  });

  it("prefere a tarefa sem horário e, entre elas, a mais longa", () => {
    const items = [
      event("e", 1, 480),
      item("marcada", 1, { time: "18:00", durationMin: 120 }),
      item("curta", 1),
      item("longa", 1, { durationMin: 60 }),
    ];
    expect(move(items)).toBe("longa: 11 > 12");
  });

  it("procura um dia em que a tarefa cabe", () => {
    expect(move([event("e", 1, 480), item("a", 1), event("sab", 2, 460)])).toBe("a: 11 > 13");
    const full = Array.from({ length: 7 }, (_, i) => event(`e${i}`, i + 1, 480));
    expect(move([...full, item("a", 1)])).toBeNull();
  });

  it("tarefa de trabalho pula o fim de semana", () => {
    expect(move([event("e", 1, 480), item("a", 1, { area: "trabalho" })])).toBe("a: 11 > 14");
  });

  it("um dia ignorado passa a vez para o próximo", () => {
    const items = [event("e", 1, 480), item("a", 1), event("f", 4, 480), item("b", 4)];
    expect(move(items)).toBe("a: 11 > 12");
    expect(move(items, [day(1)])).toBe("b: 14 > 15");
    expect(move(items, [day(1), day(4)])).toBeNull();
  });
});
