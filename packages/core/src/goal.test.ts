import { describe, expect, it } from "vitest";
import { goalProgress, goalText, isReached } from "./goal";
import { needsAi } from "./needsAi";
import { parse, parseGoal } from "./parser";
import { destinationFor } from "./route";

// Terça-feira, 8 de dezembro de 2026, 14:30.
const now = new Date(2026, 11, 8, 14, 30);
const read = (text: string) => parse(text, { now });

describe("reconhecer metas", () => {
  it.each([
    ["preciso ler 12 livros até 20/12", "Ler 12 livros", 12, null, "2026-12-20"],
    ["ler 12 livros até dia 30", "Ler 12 livros", 12, null, "2026-12-30"],
    ["quero ler doze livros até o dia 30 de dezembro", "Ler doze livros", 12, null, "2026-12-30"],
    ["ler 12 livros até dezembro", "Ler 12 livros", 12, null, "2026-12-31"],
    ["ler 4 livros até março", "Ler 4 livros", 4, null, "2027-03-31"],
    ["ler 2 livros até o fim do mês", "Ler 2 livros", 2, null, "2026-12-31"],
    ["juntar R$ 5.000 até 20/12", "Juntar R$ 5.000", 5000, null, "2026-12-20"],
    ["perder 5kg até junho", "Perder 5kg", 5, null, "2027-06-30"],
    ["preciso estudar 2h todos os dias", "Estudar 2h", 1, "day", null],
    ["estudar 2h por dia", "Estudar 2h", 1, "day", null],
    ["estudar 5h todos os dias", "Estudar 5h", 1, "day", null],
    ["estudar 1h30 por dia", "Estudar 1h30", 1, "day", null],
    ["dormir 8h por dia", "Dormir 8h", 1, "day", null],
    ["ler 20 páginas por dia até 20/12", "Ler 20 páginas", 1, "day", "2026-12-20"],
    ["estudar 2h todos os dias à noite", "Estudar 2h à noite", 1, "day", null],
    ["correr 3x por semana", "Correr", 3, "week", null],
    ["treino 3 vezes na semana", "Treino", 3, "week", null],
    ["beber água duas vezes ao dia", "Beber água", 2, "day", null],
    ["meta: ler e escrever mais", "Ler e escrever mais", null, null, null],
    ["meta: acordar às 6h todos os dias", "Acordar às 6h", 1, "day", null],
    ["Meta: estudar 2h", "Estudar 2h", null, null, null],
    ["objetivo: visitar 3 cidades", "Visitar 3 cidades", 3, null, null],
  ])("%s", (text, title, target, period, date) => {
    const items = read(text);
    expect(items).toMatchObject([{ type: "goal", title, target, period, date, time: null, durationMin: null }]);
    expect(destinationFor(items[0]!, "2026-12-08")).toBe("goals");
    expect(needsAi(text, items)).toBe(false);
  });

  it.each([
    ["comprar 12 ovos até sexta", "task"],
    ["preciso entregar 3 relatórios até sexta", "task"],
    ["pagar 2 boletos todo dia 10", "task"],
    ["ler o livro até sexta", "task"],
    ["ler 3 capítulos amanhã", "task"],
    ["estudar 3 capítulos até amanhã", "task"],
    ["ler 1984 até 20/12", "task"],
    ["estudar todos os dias", "task"],
    ["tomar remédio todos os dias às 8h", "event"],
    ["reunião 14h todos os dias", "event"],
    ["lembrar de beber água 3x por dia", "reminder"],
    ["nota: correr 3x por semana faz bem", "note"],
    ["bater a meta de vendas", "task"],
  ])("não é meta: %s", (text, type) => {
    expect(read(text)).toMatchObject([{ type }]);
  });

  it("com horário marcado, o 2h é a duração", () => {
    expect(read("estudar 2h todos os dias às 19h")).toMatchObject([{ type: "task", time: "19:00", durationMin: 120 }]);
    expect(read("acordar 5h todos os dias")).toMatchObject([{ time: "05:00" }]);
  });

  it("o prazo da meta não passa para o item seguinte", () => {
    expect(read("ler 12 livros até 20/12 e comprar pão")).toMatchObject([
      { type: "goal", date: "2026-12-20" },
      { type: "task", title: "Comprar pão", date: null },
    ]);
  });

  it("parseGoal aceita o texto com e sem o prefixo", () => {
    expect(parseGoal("comprar 12 ovos", now)).toMatchObject({ type: "goal", title: "Comprar 12 ovos", target: 12 });
    expect(parseGoal("meta: ler", now)).toMatchObject({ type: "goal", title: "Ler" });
  });
});

describe("progresso", () => {
  const goal = { date: null, target: 3, period: null, progress: 2, progressAt: "2026-12-06" } as const;

  it("a meta com total não recomeça", () => {
    expect(goalText({ ...goal, date: "2026-12-20" }, "2026-12-30")).toBe("2 de 3 · até 20/12");
    expect(goalText({ ...goal, target: null }, "2026-12-08")).toBe("");
  });

  it("a meta do dia recomeça no dia seguinte", () => {
    const daily = { ...goal, target: 1, period: "day", progress: 1 } as const;
    expect(goalText(daily, "2026-12-06")).toBe("feito hoje");
    expect(isReached(daily, "2026-12-06")).toBe(true);
    expect(goalText(daily, "2026-12-07")).toBe("todo dia");
  });

  it("a meta da semana recomeça na segunda, inclusive na virada do ano", () => {
    const weekly = { ...goal, period: "week" } as const;
    expect(goalText(weekly, "2026-12-06")).toBe("2 de 3 esta semana"); // domingo
    expect(goalText(weekly, "2026-12-07")).toBe("0 de 3 esta semana"); // segunda
    expect(goalProgress({ ...weekly, progressAt: "2026-12-31" }, "2027-01-03")).toBe(2);
    expect(goalProgress({ ...weekly, progressAt: "2026-12-31" }, "2027-01-04")).toBe(0);
  });
});
