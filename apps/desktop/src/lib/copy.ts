import { formatDay, type Item } from "@lapso/core";

/** "Pagar o boleto da internet · hoje 19:00", ou só o título quando o item não tem quando. */
export function withWhen(item: Item, today: string): string {
  const when = [item.date && formatDay(item.date, today), item.time ?? item.moment].filter(Boolean).join(" ");
  return when ? `${item.title} · ${when}` : item.title;
}

/** O que vai para a área de transferência: um item por linha. */
export const copyText = (items: Item[], today: string, when = false) =>
  items.map((i) => (when ? withWhen(i, today) : i.title)).join("\n");
