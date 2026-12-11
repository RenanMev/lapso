import { describe, expect, it } from "vitest";
import { isAsk } from "./agent";

describe("isAsk", () => {
  it.each(["joga o resto pra amanhã", "adia a academia", "quebra o relatório em passos", "o que eu tenho hoje", "tenho algo às 15h?", "Organiza meu dia", "anota o que eu copiei", "avisa a Ana que vou atrasar", "abre o link da reunião"])(
    "trata %s como pedido",
    (text) => expect(isAsk(text)).toBe(true),
  );

  it.each(["lista de compras: leite", "passa na farmácia pra comprar remédio", "quando chegar ligar pra mãe", "mudar o óleo do carro", "reunião daqui a 15 min", "avisar a Ana sobre o jantar"])(
    "trata %s como anotação",
    (text) => expect(isAsk(text)).toBe(false),
  );
});
