import type { Item } from "@lapso/core";
import { describe as group, expect, it } from "vitest";
import { describe, editPatch, parseDuration, parseTime } from "./edit";

// Quinta, 10 de dezembro de 2026, 14:21.
const now = new Date(2026, 11, 10, 14, 21);
const TODAY = "2026-12-10";

function item(title: string, overrides: Partial<Item> = {}): Item {
  return {
    id: title,
    captureId: title,
    raw: title,
    title,
    type: "task",
    date: null,
    time: null,
    durationMin: null,
    area: null,
    confidence: 1,
    status: "open",
    inInbox: false,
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
  };
}

group("editPatch", () => {
  it("numa meta, guarda o alvo que o texto não diz, e um título curto não ganha o prefixo", () => {
    const goal = item("Ler 12 livros", { type: "goal", target: 12 });
    expect(editPatch(goal, "Ler 15 livros", now)).toMatchObject({ title: "Ler 15 livros", target: 15 });
    expect(editPatch(goal, "Ler mais", now)).not.toHaveProperty("target");
    expect(editPatch(goal, "X", now).title).toBe("X");
  });

  it("tira a data e a hora do título e tira o item do Inbox", () => {
    const patch = editPatch(item("Comprar ração", { inInbox: true }), "comprar ração amanhã 9h", now);
    expect(patch).toMatchObject({ title: "Comprar ração", date: "2026-12-11", time: "09:00", inInbox: false });
  });

  it("sem data nem hora, mantém as que o item já tinha", () => {
    const patch = editPatch(item("Dentista", { type: "event", date: "2026-12-12", time: "15:00" }), "Dentista de novo", now);
    expect(patch).toEqual({ title: "Dentista de novo", userEdited: true });
  });

  it("só a hora muda a hora, e o dia continua o do item", () => {
    const patch = editPatch(item("Dentista", { type: "event", date: "2026-12-12", time: "15:00" }), "dentista 16h", now);
    expect(patch).toMatchObject({ time: "16:00", moment: null });
    expect(patch).not.toHaveProperty("date");
  });

  it("'hoje' traz para hoje", () => {
    expect(editPatch(item("Dentista", { date: "2026-12-12" }), "dentista hoje 16h", now)).toMatchObject({ date: TODAY });
  });

  it("uma tarefa vira evento ou nota, mas um evento não vira tarefa", () => {
    expect(editPatch(item("Dentista"), "dentista sexta 15h", now)).toMatchObject({ type: "event", date: "2026-12-11" });
    expect(editPatch(item("Plantas"), "ideia: plantas pra varanda", now)).toMatchObject({ type: "note" });
    expect(editPatch(item("Call", { type: "event" }), "Revisar a proposta", now)).not.toHaveProperty("type");
  });

  it("a 1h que o parser supõe para eventos não troca a duração", () => {
    const patch = editPatch(item("Call", { type: "event", date: TODAY, time: "15:00", durationMin: 30 }), "call 16h", now);
    expect(patch).not.toHaveProperty("durationMin");
  });
});

group("describe", () => {
  it("mostra o que o Lapso entendeu e para onde vai", () => {
    const next = item("Comprar ração", { date: "2026-12-11", time: "09:00", area: "casa" });
    expect(describe(next, TODAY)).toBe("Tarefa · amanhã · 09:00 · Casa → Próximos");
    expect(describe(item("Comprar ração", { inInbox: true }), TODAY)).toBe("Tarefa → Inbox");
  });
});

group("parseTime e parseDuration", () => {
  it("entendem o jeito de escrever do dia a dia", () => {
    expect(parseTime("15h", now)).toBe("15:00");
    expect(parseTime("9:30", now)).toBe("09:30");
    expect(parseTime("banana", now)).toBeNull();
    expect(parseDuration("40 min")).toBe(40);
    expect(parseDuration("1h30")).toBe(90);
    expect(parseDuration("2 horas")).toBe(120);
    expect(parseDuration("45")).toBe(45);
    expect(parseDuration("banana")).toBeNull();
  });
});
