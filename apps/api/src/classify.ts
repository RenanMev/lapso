import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  classifyResponseSchema,
  type ClassifyRequest,
  type ParsedItem,
} from "@lapso/core";

/** Modelo pequeno e barato: roda a cada captura. */
export const CLASSIFY_MODEL = "claude-haiku-5-5";

const SYSTEM = `Você é o classificador do Lapso, um app de captura rápida para pessoas com TDAH.
A pessoa escreveu às pressas, do jeito que veio. Transforme o texto em um ou mais itens.

Tipos:
- task: algo a fazer ("pagar boleto", "mandar proposta").
- event: compromisso com hora ou dia marcado, normalmente com outras pessoas ou num lugar ("reunião", "dentista", "call").
- reminder: algo que a pessoa quer ser lembrada ("lembrar de...", "não esquecer...").
- note: ideia, informação ou anotação sem ação ("ideia: ...", "a senha do wifi é...").

Regras:
- Uma frase pode ter vários itens: "reunião amanhã 15h e lembrar de mandar a proposta" vira um evento e um lembrete. Separe só quando forem coisas diferentes; "comprar pão, leite e ovos" é um item só.
- title: curto, em português, começando com maiúscula, sem a data e a hora e sem "lembrar de". Preserve nomes próprios e gírias da pessoa ("boleto da net").
- date: YYYY-MM-DD, resolvida a partir de "agora". "quinta" é a próxima quinta; se hoje é quinta, é a da semana que vem, a não ser que diga "hoje" ou "nesta". Sem data no texto: null. Se a frase dá a data só para o primeiro item e os outros claramente pertencem ao mesmo contexto, repita a data.
- time: HH:MM em 24h ou null. "às 3" sem período é 15:00. "de manhã" 09:00, "à tarde" 15:00, "à noite" 20:00.
- durationMin: só se o texto disser, ou 60 para evento com hora sem duração. Caso contrário null.
- area: trabalho, pessoal ou casa quando der pra inferir; senão null.
- confidence: de 0 a 1, o quanto você tem certeza do tipo e da data. Use menos de 0.6 quando o texto for ambíguo, curto demais ou quando você precisou chutar.
Nunca invente datas, horas ou detalhes que o texto não sugere.`;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Garante formatos que o app entende, mesmo que o modelo escorregue. */
export function sanitize(items: ParsedItem[]): ParsedItem[] {
  return items
    .map((it) => ({
      ...it,
      title: it.title.trim(),
      date: it.date && DATE_RE.test(it.date) ? it.date : null,
      time: it.time && TIME_RE.test(it.time) ? it.time : null,
      durationMin: it.durationMin && it.durationMin > 0 && it.durationMin <= 24 * 60 ? it.durationMin : null,
      confidence: Math.max(0, Math.min(1, it.confidence)),
    }))
    .filter((it) => it.title.length > 0);
}

export class ClassifyError extends Error {}

export async function classify(req: ClassifyRequest): Promise<ParsedItem[]> {
  const weekday = new Date(`${req.now.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long" });
  const response = await getClient().messages.parse({
    model: CLASSIFY_MODEL,
    max_tokens: 4096,
    system: SYSTEM,
    output_config: {
      effort: "low",
      format: zodOutputFormat(classifyResponseSchema),
    },
    messages: [
      {
        role: "user",
        content: `Agora: ${req.now} (${weekday})${req.timezone ? `, fuso ${req.timezone}` : ""}.\n\nTexto:\n${req.text}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new ClassifyError("refusal");
  if (response.stop_reason === "max_tokens") throw new ClassifyError("max_tokens");
  if (!response.parsed_output) throw new ClassifyError("unparsed");
  return sanitize(response.parsed_output.items);
}
