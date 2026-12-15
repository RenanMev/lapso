import { findLinks, maskLinks } from "./links";
import { normalize, splitSegments } from "./parser";
import type { ParsedItem } from "./types";

const bare = (link: string) => link.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
const host = (link: string) => bare(link).split(/[/?#]/)[0]!;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Quantos caracteres os dois links têm em comum desde o começo. */
function common(a: string, b: string): number {
  const [x, y] = [bare(a).toLowerCase(), bare(b).toLowerCase()];
  let n = 0;
  while (n < x.length && x[n] === y[n]) n++;
  return n;
}

const has = (item: ParsedItem, link: string) => findLinks(`${item.title}\n${item.body ?? ""}`).some((l) => l.link === link);

/** O item de que o link fala: o que tem a palavra mais perto dele, no mesmo pedaço da frase. Na dúvida, o primeiro. */
function ownerOf(items: ParsedItem[], link: string, text: string): number {
  const segment = splitSegments(text).find((s) => findLinks(s).some((l) => l.link === link));
  if (!segment || items.length < 2) return 0;
  const at = findLinks(segment).find((l) => l.link === link)!.at;
  const words = [...normalize(maskLinks(segment)).matchAll(/[a-z0-9]{3,}/g)];
  const distance = (item: ParsedItem) => {
    const title = new Set(normalize(maskLinks(item.title)).match(/[a-z0-9]{3,}/g));
    const near = words.filter((w) => title.has(w[0])).map((w) => (w.index < at ? at - w.index - w[0].length : w.index - at - link.length));
    return Math.min(...near);
  };
  const distances = items.map(distance);
  const best = Math.min(...distances);
  return Number.isFinite(best) ? distances.indexOf(best) : 0;
}

/**
 * Garante que todo link do texto esteja em algum item, igual ao que a pessoa escreveu. A IA
 * pode esquecer, cortar ou trocar um caractere, e aí o link não abre mais.
 */
export function keepLinks(items: ParsedItem[], text: string): ParsedItem[] {
  const links = [...new Set(findLinks(text).map((l) => l.link))];
  if (!links.length || !items.length) return items;
  const out = items.map((i) => ({ ...i }));
  const missing = () => links.filter((l) => !out.some((i) => has(i, l)));

  // O que a IA escreveu diferente volta a ser o original mais parecido, de preferência um que ainda falta.
  for (const item of out) {
    for (const { link: wrong } of findLinks(item.title)) {
      if (links.includes(wrong)) continue;
      const lost = missing();
      const score = (l: string) => common(l, wrong) + (lost.includes(l) ? 0.5 : 0);
      const right = links.reduce((a, b) => (score(b) > score(a) ? b : a));
      // Se o item já tem o original, a cópia errada sai.
      const put = has(item, right) ? "" : right;
      item.title = item.title.replace(new RegExp(`${escape(wrong)}(?:\\.{2,}|…)?`), () => put).replace(/\s{2,}/g, " ").trim() || right;
    }
  }

  for (const link of missing()) {
    const item = out[ownerOf(out, link, text)]!;
    // Sem o "https://", e talvez cortado. Numa nota, só o nome do site é assunto, não o link.
    const path = item.type === "note" ? "/[^\\s]*" : "(?:/[^\\s]*)?";
    const loose = new RegExp(`(?<![\\w@./-])(?:www\\.)?${escape(host(link))}${path}(?![\\w-]|\\.\\w)`, "i");
    if (loose.test(maskLinks(item.title))) {
      const m = loose.exec(maskLinks(item.title))!;
      item.title = item.title.slice(0, m.index) + link + item.title.slice(m.index + m[0].length);
    } else if (item.type === "note") item.body = [item.body, link].filter(Boolean).join("\n");
    else item.title = `${item.title} ${link}`;
  }
  return out;
}
