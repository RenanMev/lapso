import { describe, expect, it } from "vitest";
import { keepLinks } from "./keepLinks";
import { findLinks, maskLinks } from "./links";
import type { ParsedItem } from "./types";

const LINK = "https://exemplo.com/p/4377f4d38da3?v=8170b7b2";
const item = (type: ParsedItem["type"], title: string, o: Partial<ParsedItem> = {}): ParsedItem => ({
  type, title, date: null, time: null, durationMin: null, moment: null, leadMin: null, area: null, confidence: 0.9, ...o,
});
const kept = (text: string, ...items: ParsedItem[]) => keepLinks(items, text).map((i) => (i.body ? [i.title, i.body] : [i.title]));

describe("findLinks", () => {
  it.each([
    ["veja (https://exemplo.com/a).", ["https://exemplo.com/a"]],
    ["https://exemplo.com/wiki/Lapso_(app), depois", ["https://exemplo.com/wiki/Lapso_(app)"]],
    ["https://a.exemplo/1,https://b.exemplo/2;https://c.exemplo", ["https://a.exemplo/1", "https://b.exemplo/2", "https://c.exemplo"]],
    ["https://arquivo.exemplo/2020/https://exemplo.com/a", ["https://arquivo.exemplo/2020/https://exemplo.com/a"]],
    ["www.exemplo.com/a e ana@www.exemplo.com", ["www.exemplo.com/a"]],
    ["exemplo.com não conta", []],
  ])("%s", (text, links) => {
    expect(findLinks(text).map((l) => l.link)).toEqual(links);
    expect(maskLinks(text)).toHaveLength(text.length);
  });
});

describe("keepLinks", () => {
  it.each([`link projeto:${LINK}`, `link projeto: ${LINK}`])("guarda no texto da nota o que a IA esqueceu: %s", (text) => {
    expect(kept(text, item("note", "Link do projeto"))).toEqual([["Link do projeto", LINK]]);
  });

  it("não duplica o que a IA manteve", () => {
    expect(kept(`link projeto: ${LINK}`, item("note", `Projeto: ${LINK}`))).toEqual([[`Projeto: ${LINK}`]]);
    expect(kept(`${LINK} e de novo ${LINK}`, item("note", "Projeto"))).toEqual([["Projeto", LINK]]);
  });

  it.each([
    "https://exemplo.com/p/4377f4d38da3",
    "https://exemplo.com/p/4377f4d38da8?v=8170b7b2",
    "https://exemplo.com/p/4377...",
    "https://exemplo.com/p/4377…",
    "http://exemplo.com/p/4377f4d38da3?v=8170b7b2",
    "exemplo.com/p/4377f4d38da3?v=8170b7b2",
  ])("volta ao original o que a IA mudou: %s", (wrong) => {
    expect(kept(`revisar ${LINK} amanhã`, item("task", `Revisar ${wrong}`))).toEqual([[`Revisar ${LINK}`]]);
    expect(kept(`projeto: ${LINK}`, item("note", `Projeto ${wrong}`))).toEqual([[`Projeto ${LINK}`]]);
  });

  it("numa tarefa, o link fica no título", () => {
    expect(kept("revisar https://exemplo.com/doc amanhã", item("task", "Revisar documento"))).toEqual([["Revisar documento https://exemplo.com/doc"]]);
    expect(kept("revisar https://exemplo.com/doc amanhã", item("task", "Revisar exemplo.com"))).toEqual([["Revisar https://exemplo.com/doc"]]);
  });

  it("o nome do site numa nota não é o link", () => {
    expect(kept(`site bom: ${LINK}`, item("note", "Site bom: exemplo.com"))).toEqual([["Site bom: exemplo.com", LINK]]);
  });

  it("mantém os dois links, na ordem", () => {
    expect(kept("links: https://a.exemplo/1 e https://b.exemplo/2", item("note", "Links"))).toEqual([["Links", "https://a.exemplo/1\nhttps://b.exemplo/2"]]);
    expect(kept("ver https://exemplo.com/a1 e https://exemplo.com/b2", item("task", "Ver https://exemplo.com/a e https://exemplo.com/b"))).toEqual([
      ["Ver https://exemplo.com/a1 e https://exemplo.com/b2"],
    ]);
  });

  it("põe cada link no item de que ele fala", () => {
    const text = "comprar ração e revisar o contrato https://exemplo.com/contrato amanhã, ideia de viagem https://exemplo.com/praia";
    expect(kept(text, item("task", "Comprar ração"), item("task", "Revisar o contrato"), item("note", "Ideia de viagem"))).toEqual([
      ["Comprar ração"],
      ["Revisar o contrato https://exemplo.com/contrato"],
      ["Ideia de viagem", "https://exemplo.com/praia"],
    ]);
  });

  it("sem saber de quem é, usa o primeiro", () => {
    expect(kept(LINK, item("note", "Uma coisa"), item("note", "Outra"))).toEqual([["Uma coisa", LINK], ["Outra"]]);
  });

  it("sem link no texto, não mexe em nada", () => {
    const items = [item("task", "Ver https://inventado.exemplo")];
    expect(keepLinks(items, "ver o site")).toBe(items);
    expect(keepLinks([], LINK)).toEqual([]);
  });
});
