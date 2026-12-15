import { describe, expect, it } from "vitest";
import { needsAi } from "./needsAi";
import { parse, splitLines, splitSegments } from "./parser";
import { destinationFor } from "./route";

// Terça-feira, 8 de dezembro de 2026, 14:30.
const now = new Date(2026, 11, 8, 14, 30);
describe("splitLines", () => {
  it("tira marcadores e linhas vazias", () => {
    expect(splitLines("- comprar pão\r\n\n* [ ] pagar o boleto\n• dentista\n1. ligar\n2) ler\n[x] lavar\n-\n   ")).toEqual([
      "comprar pão", "pagar o boleto", "dentista", "ligar", "ler", "lavar",
    ]);
  });

  it.each(["10h dentista", "1.5 kg de carne", "-5 graus amanhã", "comprar pão - integral"])("não mexe em: %s", (text) => {
    expect(splitLines(text)).toEqual([text]);
  });
});

const one = (text: string) => {
  const items = parse(text, { now });
  expect(items).toHaveLength(1);
  return items[0]!;
};

describe("splitSegments", () => {
  it("divide no 'e' seguido de verbo", () => {
    expect(splitSegments("reunião amanhã 15h e lembrar de mandar a proposta")).toEqual([
      "reunião amanhã 15h",
      "lembrar de mandar a proposta",
    ]);
  });
  it("não divide listas de compras", () => {
    expect(splitSegments("comprar pão, leite e ovos")).toEqual(["comprar pão, leite e ovos"]);
  });
  it("divide em quebra de linha e ponto e vírgula", () => {
    expect(splitSegments("a; b\nc")).toEqual(["a", "b", "c"]);
  });
});

describe("parse", () => {
  it("exemplo do PRD: evento + lembrete herdando a data", () => {
    const [ev, rem] = parse("reunião amanhã 15h e lembrar de mandar a proposta", { now });
    expect(ev).toMatchObject({ type: "event", title: "Reunião", date: "2026-12-09", time: "15:00", durationMin: 60, area: "trabalho" });
    expect(rem).toMatchObject({ type: "reminder", title: "Mandar a proposta", date: "2026-12-09", time: null });
  });

  it("dia da semana com hora", () => {
    expect(one("call com o cliente quinta 10h")).toMatchObject({
      type: "event", title: "Call com o cliente", date: "2026-12-10", time: "10:00", area: "trabalho",
    });
  });

  it("mesmo dia da semana vai pra semana seguinte", () => {
    expect(one("terça dentista").date).toBe("2026-12-15");
    expect(one("nesta terça dentista").date).toBe("2026-12-08");
  });

  it("às 3 da tarde e às 3 sem período", () => {
    expect(one("ligar pro banco às 3 da tarde").time).toBe("15:00");
    expect(one("ligar pro banco às 3").time).toBe("15:00");
    expect(one("ligar pro banco às 3").title).toBe("Ligar pro banco");
  });

  it("hora sem dia é hoje", () => {
    expect(one("pagar boleto 16h30")).toMatchObject({ type: "task", date: "2026-12-08", time: "16:30" });
  });

  it("datas numéricas e por extenso", () => {
    expect(one("entregar relatório 15/12").date).toBe("2026-12-15");
    expect(one("renovar passaporte 3/1").date).toBe("2027-01-03");
    expect(one("aniversário da mãe 20 de janeiro").date).toBe("2027-01-20");
    expect(one("pagar aluguel dia 10").date).toBe("2026-12-10");
    expect(one("pagar aluguel dia 5").date).toBe("2027-01-05");
  });

  it.each([
    ["reunião de alinhamento daq 15 minutos", "14:45"],
    ["reuniao de alinhamento daq a 15 min", "14:45"],
    ["reunião de alinhamento daki uns quinze minutinhos", "14:45"],
    ["reunião de alinhamento daqui a vinte e cinco minutos", "14:55"],
    ["reunião de alinhamento daqui a 1h30", "16:00"],
    ["reunião de alinhamento daqui a uma hora e meia", "16:00"],
    ["reunião de alinhamento daqui a 2 horas e 15 minutos", "16:45"],
    ["reunião de alinhamento daqui a 2h", "16:30"],
    ["reunião de alinhamento daqui a meia hora", "15:00"],
  ])("%s começa às %s", (text, time) => {
    const item = one(text);
    expect(item).toMatchObject({ type: "event", title: "Reunião de alinhamento".replace("ã", text.includes("ã") ? "ã" : "a"), date: "2026-12-08", time, durationMin: 60 });
    expect(needsAi(text, [item])).toBe(false);
  });

  it("relativos", () => {
    expect(one("tirar o bolo do forno em 30 min")).toMatchObject({ date: "2026-12-08", time: "15:00" });
    expect(one("responder o João daqui a 2 dias").date).toBe("2026-12-10");
    expect(one("revisar PR depois de amanhã").date).toBe("2026-12-10");
    expect(one("planejar sprint semana que vem").date).toBe("2026-12-14");
  });

  it.each(["preparar apresentação amanhã", "tenho que ligar pro médico amanhã", "marcar reunião com cliente", "pegar o bolo 17h"])(
    "verbo no início é tarefa: %s",
    (text) => expect(one(text).type).toBe("task"),
  );

  it.each(["reunião amanhã 15h", "call com o cliente quinta 10h", "tenho dentista amanhã 10h", "jantar com a Ana sexta 20h"])(
    "compromisso sem verbo de tarefa é evento: %s",
    (text) => expect(one(text).type).toBe("event"),
  );

  it("separa o compromisso da tarefa com verbo novo", () => {
    expect(parse("dentista amanhã 10h e pegar o bolo 17h", { now }).map((i) => i.type)).toEqual(["event", "task"]);
  });

  it("intervalo vira hora + duração", () => {
    expect(one("workshop amanhã das 14h às 16h30")).toMatchObject({ time: "14:00", durationMin: 150 });
  });

  it("duração explícita", () => {
    expect(one("estudar inglês amanhã às 19h por 1h")).toMatchObject({ time: "19:00", durationMin: 60, title: "Estudar inglês" });
  });

  it("notas", () => {
    expect(one("ideia: app que lembra de beber água")).toMatchObject({ type: "note", title: "App que lembra de beber água" });
    expect(one("nota: a senha do wifi fica na geladeira").type).toBe("note");
  });

  it("mantém os verbos e a data dentro de uma nota explícita", () => {
    expect(one("Ideia: planejar e finalizar o roteiro amanhã")).toMatchObject({
      type: "note",
      title: "Planejar e finalizar o roteiro",
      date: "2026-12-09",
    });
  });

  it.each([";", "\n", "|"])("separa uma nova tarefa da nota com %j", (separator) => {
    const items = parse(`Nota: planejar, conferir e finalizar o roteiro${separator} comprar pão`, { now });
    expect(items.map(({ type, title }) => ({ type, title }))).toEqual([
      { type: "note", title: "Planejar, conferir e finalizar o roteiro" },
      { type: "task", title: "Comprar pão" },
    ]);
  });

  it("lembrete com 'me lembra'", () => {
    expect(one("me lembra de tomar o remédio às 22h")).toMatchObject({
      type: "reminder", title: "Tomar o remédio", time: "22:00", area: "pessoal",
    });
  });

  it("período do dia", () => {
    expect(one("ligar pra mãe amanhã à noite")).toMatchObject({ date: "2026-12-09", time: "20:00", title: "Ligar pra mãe" });
  });

  it("'boleto da net' é casa e, sem data, vai pro Inbox", () => {
    const item = one("boleto da net");
    expect(item.area).toBe("casa");
    expect(destinationFor(item, "2026-12-08")).toBe("inbox");
  });

  it("roteamento", () => {
    expect(destinationFor(one("call quinta 10h"), "2026-12-08")).toBe("upcoming");
    expect(destinationFor(one("pagar boleto hoje"), "2026-12-08")).toBe("today");
    expect(destinationFor(one("ideia: podcast"), "2026-12-08")).toBe("notes");
  });
});

describe("aviso pedido na frase", () => {
  it.each([
    ["Reuniao daqui a 5 minutos me notifciar 3 minutos antes", "Reuniao", "14:35", 3],
    ["reunião daqui a 5 min, me avisa 3 min antes", "Reunião", "14:35", 3],
    ["reunião hoje 16h e me lembra meia hora antes", "Reunião", "16:00", 30],
    ["reunião às 16h, me lembra 10 min antes da reunião", "Reunião", "16:00", 10],
    ["reunião às 16h me avisa 10 min antes da reunião", "Reunião", "16:00", 10],
    ["reunião às 16h, avise-me 1h30 antes", "Reunião", "16:00", 90],
    ["reunião hoje 16h; avisar com 10 minutos de antecedência", "Reunião", "16:00", 10],
    ["me avisa 10 min antes da reunião com a Ana às 16h", "Reunião com a Ana", "16:00", 10],
    ["dentista amanhã 9h e quero que vc me avise uma hora antes", "Dentista", "09:00", 60],
    ["Reunião daq 4 min me chamda daq a 1 minuto", "Reunião", "14:34", 3],
    ["reunião às 16h, me lembra daqui a 1 hora", "Reunião", "16:00", 30],
    ["reunião hoje 15h me chama 5 min antes", "Reunião", "15:00", 5],
  ])("%s", (text, title, time, leadMin) => {
    const item = one(text);
    expect(item).toMatchObject({ type: "event", title, time, leadMin });
    expect(needsAi(text, [item])).toBe(false);
  });

  it("vale para tarefa, e o próximo item não herda", () => {
    expect(parse("pagar o boleto hoje 16h, me lembra 10 min antes e comprar pão", { now })).toMatchObject([
      { type: "task", title: "Pagar o boleto", time: "16:00", leadMin: 10 },
      { title: "Comprar pão", leadMin: null },
    ]);
    expect(one("me lembra 10 min antes de tomar o remédio às 22h")).toMatchObject({ title: "Tomar o remédio", time: "22:00", leadMin: 10 });
  });

  it("sem outra hora, \"me lembra daqui a 10 min\" é a hora do próprio lembrete", () => {
    expect(one("me lembra daqui a 10 min de tirar o bolo")).toMatchObject({ title: "Tirar o bolo", time: "14:40", leadMin: null });
    expect(one("lembrar amanhã de pagar a conta")).toMatchObject({ type: "reminder", title: "Pagar a conta" });
    expect(one("chamar o João daqui a 10 min")).toMatchObject({ title: "Chamar o João", time: "14:40", leadMin: null });
  });

  it.each([
    ["chegar no aeroporto 2 horas antes", "Chegar no aeroporto 2 horas antes"],
    ["avisar a Ana 10 min antes do voo", "Avisar a Ana 10 min antes do voo"],
    ["ideia: me avisar 10 min antes", "Me avisar 10 min antes"],
    ["me avisa 10 min antes", "Me avisa 10 min antes"],
    ["lembrar de separar 10 minutos antes de dormir", "Separar 10 minutos"],
    ["pedir pro João avisar 10 min antes", "Pedir pro João avisar 10 min antes"],
    ["reunião amanhã, me avisa 10 min antes da reunião", "Reunião, me avisa 10 min antes da reunião"],
    ["me lembra 10 min antes de levar o caderno", "10 min antes de levar o caderno"],
  ])("não mexe em: %s", (text, title) => {
    const item = one(text);
    expect(item.leadMin).toBeNull();
    expect(item.title.toLowerCase()).toBe(title.toLowerCase());
  });
});

describe("momento", () => {
  it.each([
    ["ligar pro banco amanhã depois do almoço", "Ligar pro banco", "depois do almoço", "2026-12-09"],
    ["depois do almoço ligar pro banco amanhã", "Ligar pro banco", "depois do almoço", "2026-12-09"],
    ["Tomar o remédio hoje Antes de Dormir", "Tomar o remédio", "antes de dormir", "2026-12-08"],
    ["comprar pão depois de sair do trabalho", "Comprar pão", "depois de sair do trabalho", null],
    ["arrumar a mala antes do jantar.", "Arrumar a mala", "antes do jantar", null],
    ["ligar pra loja depois de amanhã depois da aula", "Ligar pra loja", "depois da aula", "2026-12-10"],
  ])("%s", (text, title, moment, date) => {
    expect(one(text)).toMatchObject({ title, moment, date, time: null });
  });

  it("sem data, vai pro Inbox", () => {
    expect(destinationFor(one("ligar pro banco depois do almoço"), "2026-12-08")).toBe("inbox");
  });

  it("não muda o tipo nem a área do item", () => {
    expect(one("comprar pão amanhã depois do trabalho").area).toBe(one("comprar pão amanhã").area);
    expect(one("pão amanhã depois da aula").type).toBe("task");
  });

  it.each([
    "ver quando sai o resultado",
    "ligar pro banco depois da reunião com a Ana",
    "mandar depois do almoço o relatório",
    "pensar no que vem depois da escolha",
    "ver o antes e depois da reforma",
    "pagar o boleto depois de amanhã",
    "ler o livro antes que acabe o prazo",
    "depois do almoço",
    "ligar pro banco quando der",
  ])("não mexe em: %s", (text) => {
    expect(one(text).moment).toBeNull();
  });

  it("'depois de amanhã' continua sendo data", () => {
    expect(one("pagar o boleto depois de amanhã")).toMatchObject({ title: "Pagar o boleto", date: "2026-12-10" });
  });
});

describe("links", () => {
  it.each([
    ["link projeto:https://exemplo.com/p/4377f4d38da3?v=8170b7b2", "Link projeto:https://exemplo.com/p/4377f4d38da3?v=8170b7b2"],
    ["link projeto: https://exemplo.com/p/43?v=81", "Link projeto: https://exemplo.com/p/43?v=81"],
    ["ler https://exemplo.com/05/11/noticia", "Ler https://exemplo.com/05/11/noticia"],
    ["ver https://exemplo.com/a;b=1?t=15:30&p=em-2-dias", "Ver https://exemplo.com/a;b=1?t=15:30&p=em-2-dias"],
    ["https://exemplo.com/Doc-", "https://exemplo.com/Doc-"],
  ])("não lê data nem corta dentro do link: %s", (text, title) => {
    expect(parse(text, { now: new Date("2026-12-10T14:21:00") })).toMatchObject([{ title, date: null, time: null }]);
  });

  it("a frase em volta do link continua valendo", () => {
    expect(parse("revisar https://exemplo.com/reuniao/15h amanhã, ligar pra Ana", { now: new Date("2026-12-10T14:21:00") })).toMatchObject([
      { type: "task", title: "Revisar https://exemplo.com/reuniao/15h", date: "2026-12-11", time: null },
      { type: "task", title: "Ligar pra Ana" },
    ]);
  });
});
