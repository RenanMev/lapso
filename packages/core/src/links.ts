/** Um link vai até o espaço. Uma vírgula, `;` ou `|` logo antes de outro link separa os dois. */
const LINK = /(?:https?:\/\/|(?<![\w@./-])www\.)(?:(?![,;|]+https?:\/\/)[^\s<>"“”])+/gi;

/** Tira a pontuação da frase que ficou colada no fim: "(veja https://exemplo.com/a)." */
function trimEnd(link: string): string {
  for (;;) {
    const last = link.at(-1)!;
    const open = { ")": "(", "]": "[", "}": "{" }[last];
    const loose = open ? link.split(last).length > link.split(open).length : /[.,;:!?'’…*]/.test(last);
    if (!loose) return link;
    link = link.slice(0, -1);
  }
}

/** Os links do texto, como a pessoa escreveu, e onde cada um começa. */
export const findLinks = (text: string): Array<{ link: string; at: number }> =>
  [...text.matchAll(LINK)].map((m) => ({ link: trimEnd(m[0]), at: m.index }));

/** O texto com os links apagados, no mesmo comprimento: o que está dentro deles não é data, hora nem assunto. */
export function maskLinks(text: string): string {
  let out = text;
  for (const { link, at } of findLinks(text)) out = out.slice(0, at) + "\u0001".repeat(link.length) + out.slice(at + link.length);
  return out;
}
