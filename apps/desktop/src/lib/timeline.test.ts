import type { Item } from "@lapso/core";
import { expect, it } from "vitest";
import { HOUR, startAt, timeline } from "./timeline";

const at = (hour: number, minute = 0) => new Date(2026, 11, 10, hour, minute);

const item = (id: string, time: string, durationMin: number | null = null): Item => ({
  id,
  captureId: id,
  raw: id,
  title: id,
  type: "event",
  date: "2026-12-10",
  time,
  durationMin,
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
});

const lanes = (items: Item[]) => timeline(items, at(8)).blocks.map((b) => `${b.item.id} ${b.lane + 1}/${b.lanes}`);

it("a hora de soltar anda de 15 em 15 minutos e fica dentro do dia", () => {
  expect(startAt(0, 13 * 60)).toBe("13:00");
  expect(startAt(HOUR * 1.3, 13 * 60)).toBe("14:15");
  expect(startAt(HOUR * 2, 13 * 60, 30)).toBe("14:30");
  expect(startAt(-500, 0)).toBe("00:00");
  expect(startAt(HOUR * 4, 21 * 60)).toBe("23:45");
});

it("itens no mesmo horário ficam lado a lado", () => {
  expect(lanes([item("a", "10:00"), item("b", "10:00"), item("c", "10:30"), item("d", "11:30")])).toEqual([
    "a 1/3",
    "b 2/3",
    "c 3/3",
    "d 1/1",
  ]);
});

it("quem só encosta usa a largura toda, e a coluna que vagou é reaproveitada", () => {
  expect(lanes([item("a", "10:00"), item("b", "11:00")])).toEqual(["a 1/1", "b 1/1"]);
  expect(lanes([item("a", "10:00", 120), item("b", "10:00", 30), item("c", "11:00", 30)])).toEqual(["a 1/2", "b 2/2", "c 2/2"]);
});

it("item curto ocupa meia hora na tela e não cobre o espaço livre", () => {
  const { blocks, free, freeMin } = timeline([item("a", "10:00", 10)], at(10));
  expect(blocks[0]).toMatchObject({ start: 600, end: 630 });
  expect(free).toEqual([{ start: 630, end: 1200, min: 590 }]);
  expect(freeMin).toBe(590);
});

it("começa uma hora antes e vai até as 20h ou até o último item", () => {
  expect(timeline([], at(14, 21))).toMatchObject({ from: 13 * 60, to: 20 * 60 });
  expect(timeline([item("a", "10:00", 300)], at(14, 21))).toMatchObject({ from: 10 * 60 });
  expect(timeline([item("a", "23:30")], at(22))).toMatchObject({ from: 21 * 60, to: 25 * 60, free: [] });
  expect(timeline([], at(0, 10))).toMatchObject({ from: 0 });
});
