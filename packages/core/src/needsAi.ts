import { maskLinks } from "./links";
import { EVENT_WORDS, normalize } from "./parser";
import type { ParsedItem } from "./types";

const SURE = 0.8;
const MAX_WORDS = 8;

const MISREAD = /\bsegunda (?:via|vez|parte|opcao)\b|\bas \d{1,2} (?!horas\b)[a-z]+s\b/;

const DOUBT = new RegExp(
  [
    "\\b(?:nao|alias|quer dizer|na verdade|digo|espera|ou|depois)\\b",
    "\\b(?:hoje|amanha|ontem|manha|tarde|noite|semana|mes|domingo|segunda|terca|quarta|quinta|sexta|sabado)\\b",
    "\\bas (?:\\d|uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\\b",
    "\\d\\s*(?:h|:|/)",
    `(?:,|\\be) (?:(?:a|o|um|uma) )?(?:[a-z]+[aei]r|${EVENT_WORDS.join("|")})\\b`,
  ].join("|"),
);

export function needsAi(text: string, items: ParsedItem[]): boolean {
  if (!/\s/.test(text.trim())) return false;
  // A IA não conhece metas: refazer a captura trocaria a meta por uma tarefa.
  if (items.some((i) => i.type === "goal")) return false;
  if (MISREAD.test(normalize(maskLinks(text)))) return true;
  return items.some(({ type, title, confidence }) => {
    if (confidence < SURE) return true;
    if (type === "note") return false;
    return title.split(/\s+/).length > MAX_WORDS || DOUBT.test(normalize(maskLinks(title)));
  });
}
