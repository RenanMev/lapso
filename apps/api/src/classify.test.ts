import { describe, expect, it } from "vitest";
import { sanitize } from "./classify";

describe("sanitize", () => {
  it("descarta formatos inválidos e itens sem título", () => {
    const out = sanitize([
      { type: "event", title: " Reunião ", date: "amanhã", time: "3pm", durationMin: -5, area: null, confidence: 1.4 },
      { type: "task", title: "  ", date: null, time: null, durationMin: null, area: null, confidence: 0.9 },
    ]);
    expect(out).toEqual([
      { type: "event", title: "Reunião", date: null, time: null, durationMin: null, area: null, confidence: 1 },
    ]);
  });
});
