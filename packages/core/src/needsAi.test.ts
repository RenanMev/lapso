import { expect, it } from "vitest";
import { needsAi } from "./needsAi";
import { parse } from "./parser";

const ask = (text: string) => needsAi(text, parse(text, { now: new Date(2026, 11, 10, 10, 0) }));

it.each([
  "comprar pão",
  "pagar o boleto da net amanhã",
  "reunião com o cliente amanhã às 15h",
  "Reunião com o cliente amanhã às 15h. Lembrar de mandar a proposta hoje.",
  "dentista quinta às 9h30",
  "ligar pro João em 30 minutos",
  "me lembra de tomar o remédio às 8 da noite",
  "Não esquecer de levar o guarda-chuva amanhã",
  "comprar pão, leite e ovos",
  "ideia: app que não avisa depois das 22h, ou só amanhã",
  "Call com o cliente amanhã às três da tarde e lembrar de mandar a proposta hoje.",
  "mercado",
])("não precisa da IA: %s", (text) => expect(ask(text)).toBe(false));

it.each([
  "mandar a proposta amanhã, não, a proposta é hoje",
  "ligar pro João sexta ou sábado",
  "call amanhã às três",
  "comprar pão e reunião com a Ana às 15h",
  "comprar pão e passar no banco",
  "pagar segunda via do boleto",
  "fazer as 2 coisas",
  "o João falou do contrato",
  "reunião com a Ana",
  "preparar a apresentação de resultados do trimestre pro time novo de vendas",
])("precisa da IA: %s", (text) => expect(ask(text)).toBe(true));
