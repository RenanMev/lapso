import { addDays, toISODate, type Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { buildView, navigable, pickTarget } from "./views";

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
    ...overrides,
  };
}

describe("buildView", () => {
  const seventh = item("seventh", 7);
  const eighth = item("eighth", 8);
  const sameDay = item("same-day", 8, { time: "09:00" });
  const later = item("later", 9);
  const items = [eighth, later, seventh, sameDay];

  it("includes day 7 and leaves later days out by default", () => {
    expect(buildView("upcoming", items, now, null).sections).toEqual([
      { id: day(7), title: day(7), items: [seventh] },
    ]);
  });

  it("opens a day 8 palette result in Próximos and keeps it selectable until normal navigation resumes", () => {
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

  it("does not add or mark a section when the chosen item is within the week", () => {
    expect(buildView("upcoming", items, now, null, seventh.id)).toEqual(buildView("upcoming", items, now, null));
  });

  it("ignores the reveal in Hoje, Inbox and Notas", () => {
    const inbox = item("inbox", 8, { inInbox: true });
    const note = item("note", 8, { type: "note" });
    const all = [...items, inbox, note];

    for (const view of ["today", "inbox", "notes"] as const) {
      expect(buildView(view, all, now, null, eighth.id)).toEqual(buildView(view, all, now, null));
    }
    expect(buildView("inbox", all, now, null, eighth.id).sections.flatMap((section) => section.items)).toEqual([inbox]);
    expect(buildView("notes", all, now, null, eighth.id).sections.flatMap((section) => section.items)).toEqual([note]);
  });

  it("only reveals eligible items in the current area", () => {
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
  it("opens a day 3 palette result in Próximos without marking its section", () => {
    const third = item("third", 3);
    const target = pickTarget(third, day(0));
    expect(target).toEqual({ view: "upcoming", revealedId: third.id });

    const model = buildView(target.view, [third], now, null, target.revealedId);
    expect(model.sections).toEqual([{ id: day(3), title: day(3), items: [third] }]);
    expect(navigable(model, new Set())).toEqual([third]);
  });

  it("routes a future Inbox note to Inbox without revealing it", () => {
    const inbox = item("inbox", 8, { inInbox: true, type: "note" });
    expect(pickTarget(inbox, day(0))).toEqual({ view: "inbox" });
  });

  it("routes a future note to Notas without revealing it", () => {
    const note = item("note", 8, { type: "note" });
    expect(pickTarget(note, day(0))).toEqual({ view: "notes" });
  });

  it("routes an item dated today to Hoje without revealing it", () => {
    expect(pickTarget(item("today", 0), day(0))).toEqual({ view: "today" });
  });
});
