import { formatDay, type Item } from "@lapso/core";

/** "Pagar o boleto da internet · hoje 19:00", ou só o título quando o item não tem quando. */
export function withWhen(item: Item, today: string): string {
  const when = [item.date && formatDay(item.date, today), item.time ?? item.moment].filter(Boolean).join(" ");
  return when ? `${item.title} · ${when}` : item.title;
}

/** O que vai para a área de transferência: um item por linha, e a nota com o texto dela. */
export function copyText(items: Item[], today: string, when = false): string {
  const body = (i: Item) => i.type === "note" && i.body?.trim();
  const texts = items.map((i) => [when ? withWhen(i, today) : i.title, body(i)].filter(Boolean).join("\n"));
  // Com texto de várias linhas, um espaço separa uma nota da outra.
  return texts.join(items.some(body) ? "\n\n" : "\n");
}
