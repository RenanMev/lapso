import { LOW_CONFIDENCE, type Destination, type ParsedItem } from "./types";

/**
 * Para onde um item vai assim que é salvo.
 *
 * Inbox recebe o que a IA não teve certeza e as tarefas e lembretes sem data:
 * coisa sem data some, então ela fica no Inbox até alguém decidir quando.
 * Notas não precisam de data.
 */
export function needsInbox(item: Pick<ParsedItem, "type" | "date" | "confidence">): boolean {
  if (item.confidence < LOW_CONFIDENCE) return true;
  if (item.type === "note") return false;
  return item.date === null;
}

export function destinationFor(
  item: Pick<ParsedItem, "type" | "date" | "confidence">,
  today: string,
): Destination {
  if (needsInbox(item)) return "inbox";
  if (item.type === "note") return "notes";
  return item.date! <= today ? "today" : "upcoming";
}
