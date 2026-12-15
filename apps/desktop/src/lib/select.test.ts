import { describe, expect, it } from "vitest";
import { NO_MARKS, extend, toggle } from "./select";

const order = ["a", "b", "c", "d", "e"];
const ids = (m: { ids: ReadonlySet<string> }) => [...m.ids].sort().join("");

describe("seleção de vários", () => {
  it("estende, encolhe ao voltar e atravessa o ponto de partida", () => {
    let m = extend(order, NO_MARKS, "c", "d");
    expect(ids(m)).toBe("cd");
    m = extend(order, m, "d", "e");
    expect(ids(m)).toBe("cde");
    m = extend(order, m, "e", "d");
    expect(ids(m)).toBe("cd");
    m = extend(order, extend(order, m, "d", "c"), "c", "b");
    expect(ids(m)).toBe("bc");
  });

  it("mantém o que foi marcado fora do trecho", () => {
    expect(ids(extend(order, toggle(NO_MARKS, "a"), "c", "d"))).toBe("acd");
  });

  it("marca e desmarca", () => {
    const m = toggle(toggle(NO_MARKS, "a"), "b");
    expect(ids(m)).toBe("ab");
    expect(ids(toggle(m, "a"))).toBe("b");
  });

  it("recomeça do item atual quando o ponto de partida saiu da lista", () => {
    expect(ids(extend(order, { ids: new Set(), anchor: "x" }, "b", "c"))).toBe("bc");
  });
});
