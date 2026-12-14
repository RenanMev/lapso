import { describe, expect, it } from "vitest";
import { SHORTCUTS, bindings, filterShortcuts, keysOf } from "./shortcuts";

describe("atalhos", () => {
  it("nenhuma tecla faz duas coisas", () => {
    const keys = SHORTCUTS.flatMap((s) => s.bind ?? []);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it("o filtro acha pelo nome, sem acento, e pela tecla", () => {
    expect(filterShortcuts("copiar").map((s) => s.id)).toEqual(["copy", "copy-when"]);
    expect(filterShortcuts("adiar").map((s) => s.id)).toEqual(["defer"]);
    expect(filterShortcuts("area").map((s) => s.id)).toContain("area");
    expect(filterShortcuts("Ctrl Z").map((s) => s.id)).toEqual(["undo"]);
    expect(filterShortcuts("  ")).toHaveLength(SHORTCUTS.length);
  });

  it("liga cada tecla ao que a executa, e só o que tem quem execute", () => {
    const fn = () => {};
    expect(bindings({ capture: fn, undo: fn })).toEqual({ "n n": fn, "$mod+n": fn, "$mod+z": fn });
    expect(Object.keys(bindings({ plan: fn, "go-upcoming": fn }))).toEqual(["g p", "p"]);
    expect(keysOf("redo")).toBe("Ctrl Shift Z");
    expect(keysOf("nada")).toBe("");
  });
});
