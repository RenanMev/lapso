import type { Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { reason, suggestions } from "./inbox";

const thursday = new Date(2026, 11, 10, 14, 21);

const item = (overrides: Partial<Item> = {}): Item => ({
  id: "a",
  captureId: "a",
  raw: "a",
  title: "a",
  type: "task",
  date: null,
  time: null,
  durationMin: null,
  area: null,
  confidence: 0.9,
  status: "open",
  inInbox: true,
  aiStatus: "skipped",
  userEdited: false,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
  completedAt: null,
  spentSec: 0,
  moment: null,
  leadMin: null,
  afterId: null,
  body: null,
  ...overrides,
});

const busy = (date: string) =>
  item({ id: date, type: "event", date, time: "08:00", durationMin: 720, inInbox: false });

const labels = (it: Item, items: Item[] = [], now = thursday) => suggestions(it, items, now).map((s) => s.label);

describe("suggestions", () => {
  it("sem data: o primeiro horário livre, hoje, amanhã e o fim de semana", () => {
    expect(labels(item())).toEqual(["Hoje, 14:30", "Hoje", "Amanhã", "Sábado"]);
  });

  it("pula os dias sem horário livre", () => {
    expect(labels(item(), [busy("2026-12-10"), busy("2026-12-11")])[0]).toBe("Sábado, 08:00");
    expect(labels(item({ durationMin: 780 }))).toEqual(["Hoje", "Amanhã", "Sábado"]);
  });

  it("incerto: a data que a frase trazia vem primeiro", () => {
    expect(labels(item({ date: "2026-12-14", time: "09:00", confidence: 0.4 }))).toEqual([
      "Segunda, 09:00",
      "Hoje",
      "Amanhã, 09:00",
      "Sábado, 09:00",
    ]);
    expect(labels(item({ date: "2026-12-10" }))).toEqual(["Hoje", "Amanhã", "Sábado"]);
  });

  it("data ou horário que já passou não é sugerido", () => {
    expect(labels(item({ date: "2026-12-08" }))[0]).toBe("Hoje, 14:30");
    expect(labels(item({ time: "09:00" }))).toEqual(["Amanhã, 09:00", "Hoje", "Sábado, 09:00"]);
    expect(labels(item({ time: "18:00" }))[0]).toBe("Hoje, 18:00");
  });

  it("perto do fim de semana sugere a segunda", () => {
    expect(labels(item(), [], new Date(2026, 11, 11, 9))).toContain("Segunda");
    expect(labels(item(), [], new Date(2026, 11, 12, 9))).toContain("Segunda");
    expect(labels(item(), [], new Date(2026, 11, 13, 9))).toContain("Sábado");
  });

  it("nota vai para Notas", () => {
    expect(labels(item({ type: "note" }))).toEqual(["Guardar em Notas"]);
  });
});

it("reason diz por que o item está no Inbox", () => {
  expect(reason(item())).toBe("sem data");
  expect(reason(item({ date: "2026-12-11", confidence: 0.4 }))).toBe("incerto");
  expect(reason(item({ type: "note", confidence: 0.4 }))).toBe("incerto");
});
