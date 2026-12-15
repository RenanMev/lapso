import type { Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { copyText, withWhen } from "./copy";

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

describe("withWhen", () => {
  it("junta o dia e a hora ao título", () => {
    expect(withWhen(item("Pagar o boleto da internet", { date: TODAY, time: "19:00" }), TODAY)).toBe(
      "Pagar o boleto da internet · hoje 19:00",
    );
  });

  it("usa o momento quando não tem hora", () => {
    expect(withWhen(item("Ligar pro banco", { date: "2026-12-11", moment: "depois do almoço" }), TODAY)).toBe(
      "Ligar pro banco · amanhã depois do almoço",
    );
  });

  it("sem data nem hora, fica só o título", () => {
    expect(withWhen(item("Comprar ração"), TODAY)).toBe("Comprar ração");
  });
});

describe("copyText", () => {
  it("põe um item por linha", () => {
    const items = [item("Comprar pão"), item("Dentista", { date: "2026-12-11", time: "10:00" })];
    expect(copyText(items, TODAY)).toBe("Comprar pão\nDentista");
    expect(copyText(items, TODAY, true)).toBe("Comprar pão\nDentista · amanhã 10:00");
  });

  it("leva o texto da nota junto", () => {
    const note = item("Plantas pra varanda", { type: "note", body: "- lavanda\n- alecrim\n" });
    expect(copyText([note], TODAY)).toBe("Plantas pra varanda\n- lavanda\n- alecrim");
    expect(copyText([note, item("Comprar pão")], TODAY)).toBe("Plantas pra varanda\n- lavanda\n- alecrim\n\nComprar pão");
  });
});
