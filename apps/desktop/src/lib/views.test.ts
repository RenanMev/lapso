import { addDays, toISODate, type Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { plannable } from "./plan";
import { buildView, lateText, navigable, pickTarget, remainingToday } from "./views";

const now = new Date(2026, 11, 8, 12);
const day = (offset: number) => toISODate(addDays(now, offset));

function item(id: string, offset: number, overrides: Partial<Item> = {}): Item {
  return {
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
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    completedAt: null,
    spentSec: 0,
    moment: null,
    leadMin: null,
    afterId: null,
    body: null,
    ...overrides,
  };
}

describe("metas", () => {
  const goal = (id: string, offset: number) => item(id, offset, { type: "goal", target: 12 });
  const goals = [goal("depois", 5), goal("hoje", 0), goal("vencida", -3)];

  it("ficam todas numa seção no fim de Hoje, sem cobrar o prazo", () => {
    const model = buildView("today", goals, now, null);
    expect(model.sections.filter((s) => s.items.length).map((s) => [s.id, s.items.map((i) => i.id)])).toEqual([["goals", ["vencida", "hoje", "depois"]]]);
    expect(lateText(goals[2]!, now)).toBeNull();
    expect(pickTarget(goals[0]!, day(0))).toEqual({ view: "today" });
  });

  it("não entram em Próximos, no planejamento nem na bandeja", () => {
    expect(buildView("upcoming", goals, now, null).sections).toEqual([]);
    expect(plannable(goals, now)).toEqual([]);
    expect(remainingToday(goals, now)).toEqual([]);
  });
});

describe("buildView", () => {
  const seventh = item("seventh", 7);
  const eighth = item("eighth", 8);
  const sameDay = item("same-day", 8, { time: "09:00" });
  const later = item("later", 9);
  const items = [eighth, later, seventh, sameDay];

  it("inclui o dia 7 e mantém os dias posteriores fora da navegação normal", () => {
    expect(buildView("upcoming", items, now, null).sections).toEqual([
      { id: day(7), title: day(7), items: [seventh] },
    ]);
  });

  it("abre o resultado do dia 8 em Próximos e o mantém selecionável até voltar à navegação normal", () => {
    const target = pickTarget(eighth, day(0));
    expect(target).toEqual({ view: "upcoming", revealedId: eighth.id });

    const model = buildView(target.view, items, now, null, target.revealedId);

    expect(model.sections).toEqual([
      { id: day(7), title: day(7), items: [seventh] },
      { id: day(8), title: day(8), items: [sameDay, eighth], revealed: true },
    ]);
    expect(navigable(model, new Set())).toEqual([seventh, sameDay, eighth]);

    const normal = buildView(target.view, items, now, null);
    expect(normal.sections).toEqual([{ id: day(7), title: day(7), items: [seventh] }]);
    expect(navigable(normal, new Set())).toEqual([seventh]);
  });

  it("não adiciona nem sinaliza uma seção para o item dentro da semana", () => {
    expect(buildView("upcoming", items, now, null, seventh.id)).toEqual(buildView("upcoming", items, now, null));
  });

  it("ignora o destaque em Hoje, Inbox e Notas", () => {
    const inbox = item("inbox", 8, { inInbox: true });
    const note = item("note", 8, { type: "note" });
    const all = [...items, inbox, note];

    for (const view of ["today", "inbox", "notes"] as const) {
      expect(buildView(view, all, now, null, eighth.id)).toEqual(buildView(view, all, now, null));
    }
    expect(buildView("inbox", all, now, null, eighth.id).sections.flatMap((section) => section.items)).toEqual([inbox]);
    expect(buildView("notes", all, now, null, eighth.id).sections.flatMap((section) => section.items)).toEqual([note]);
  });

  it("mostra apenas itens elegíveis da área atual", () => {
    const inbox = item("inbox", 8, { inInbox: true });
    const note = item("note", 8, { type: "note" });
    const done = item("done", 8, { status: "done" });

    for (const chosen of [inbox, note, done]) {
      expect(buildView("upcoming", [chosen], now, null, chosen.id).sections).toEqual([]);
    }
    expect(buildView("upcoming", items, now, "casa", eighth.id).sections).toEqual([]);
  });
});

describe("pickTarget", () => {
  it("abre um resultado do dia 3 em Próximos sem destacar a seção", () => {
    const third = item("third", 3);
    const target = pickTarget(third, day(0));
    expect(target).toEqual({ view: "upcoming", revealedId: third.id });

    const model = buildView(target.view, [third], now, null, target.revealedId);
    expect(model.sections).toEqual([{ id: day(3), title: day(3), items: [third] }]);
    expect(navigable(model, new Set())).toEqual([third]);
  });

  it("mantém uma nota futura do Inbox no Inbox", () => {
    const inbox = item("inbox", 8, { inInbox: true, type: "note" });
    expect(pickTarget(inbox, day(0))).toEqual({ view: "inbox" });
  });

  it("abre uma nota futura em Notas", () => {
    const note = item("note", 8, { type: "note" });
    expect(pickTarget(note, day(0))).toEqual({ view: "notes" });
  });

  it("abre um item de hoje em Hoje", () => {
    expect(pickTarget(item("today", 0), day(0))).toEqual({ view: "today" });
  });
});

describe("o que ficou pra trás", () => {
  it("separa os dias anteriores, do mais recente ao mais antigo", () => {
    const items = [item("antigo", -6), item("hoje", 0), item("ontem", -1), item("passou", 0, { time: "09:00" })];
    const ids = (id: string) => buildView("today", items, now, null).sections.find((s) => s.id === id)!.items.map((i) => i.id);
    expect(ids("behind")).toEqual(["ontem", "antigo"]);
    expect(ids("untimed")).toEqual(["passou", "hoje"]);
  });

  it("diz de quando é, sem cobrar", () => {
    const text = (offset: number, overrides?: Partial<Item>) => lateText(item("a", offset, overrides), now);
    expect(text(-1)).toBe("ficou de ontem");
    expect(text(-2)).toBe("ficou de domingo");
    expect(text(-7)).toBe("ficou de 01/12");
    expect(text(0, { time: "09:00" })).toBe("era às 09:00");
    expect(text(0)).toBeNull();
    expect(text(-1, { status: "done" })).toBeNull();
  });
});

it("remainingToday traz só o que falta hoje, com o de agora primeiro", () => {
  const items = [
    item("sem hora", 0),
    item("tarde", 0, { time: "18:00" }),
    item("agora", 0, { type: "event", time: "11:30" }),
    item("passou", 0, { type: "event", time: "08:00" }),
    item("feita", 0, { status: "done", completedAt: now.toISOString() }),
    item("ontem", -1),
    item("amanhã", 1),
    item("inbox", 0, { inInbox: true }),
  ];
  expect(remainingToday(items, now).map((i) => i.id)).toEqual(["agora", "tarde", "sem hora"]);
});
