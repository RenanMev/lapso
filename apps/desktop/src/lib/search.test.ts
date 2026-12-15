import type { Item } from "@lapso/core";
import { describe, expect, it } from "vitest";
import { resultWhen, search, searchIndex } from "./search";

const today = "2026-12-10";
const item = (title: string, o: Partial<Item> = {}): Item => ({
  id: title, captureId: title, raw: title, title, type: "task", date: null, time: null, durationMin: null, area: null,
  confidence: 1, status: "open", inInbox: false, aiStatus: "skipped", userEdited: false, createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z", completedAt: null, spentSec: 0, moment: null, leadMin: null, afterId: null, body: null, ...o,
});
const done = (title: string, day: string, o: Partial<Item> = {}) => item(title, { status: "done", completedAt: `${day}T15:00:00.000Z`, ...o });

const index = searchIndex([
  done("Pagar o boleto do condomínio", "2026-12-02"),
  done("Boleto do gás", "2026-12-05"),
  item("Ideia: débito automático nos boletos", { type: "note" }),
  item("Pagar o boleto da internet", { date: today, time: "19:00" }),
  item("Boleto errado", { status: "discarded" }),
  item("Comprar pão"),
]);
const titles = (...args: [string, Parameters<typeof search>[2], boolean?]) => search(index, ...args).map((i) => i.title);

describe("busca", () => {
  it("acha abertos e concluídos, abertos primeiro e o concluído mais recente antes", () => {
    expect(titles("boleto", "all")).toEqual([
      "Pagar o boleto da internet", "Ideia: débito automático nos boletos", "Boleto do gás", "Pagar o boleto do condomínio",
    ]);
  });

  it("ignora acento, maiúscula e a ordem das palavras", () => {
    expect(titles("CONDOMINIO pagar", "all")).toEqual(["Pagar o boleto do condomínio"]);
  });

  it("filtra, e só mostra descartados quando pedem", () => {
    expect(titles("boleto", "open")).toHaveLength(2);
    expect(titles("boleto", "notes")).toEqual(["Ideia: débito automático nos boletos"]);
    expect(titles("boleto", "done")).not.toContain("Boleto errado");
    expect(titles("boleto", "done", true)).toContain("Boleto errado");
    expect(titles("", "open")).toHaveLength(3);
  });

  it("acha pelo texto da nota", () => {
    const notes = searchIndex([item("Plantas pra varanda", { type: "note", body: "Perguntar no viveiro" })]);
    expect(search(notes, "viveiro", "all")).toHaveLength(1);
  });

  it("diz quando é ou quando foi", () => {
    expect(resultWhen(item("a", { date: today, time: "19:00" }), today)).toBe("hoje 19:00");
    expect(resultWhen(item("a", { inInbox: true }), today)).toBe("Inbox");
    expect(resultWhen(done("a", "2026-12-02"), today)).toBe("concluída 2 dez");
    expect(resultWhen(done("a", "2026-12-09", { type: "event" }), today)).toBe("concluído ontem");
    expect(resultWhen(done("a", "2025-12-02"), today)).toBe("concluída 2 dez 2025");
    expect(resultWhen(item("a", { status: "discarded" }), today)).toBe("descartada 1 dez");
  });
});
