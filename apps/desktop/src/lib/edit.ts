import {
  DESTINATION_LABEL,
  TYPE_LABEL,
  destinationFor,
  formatDay,
  formatDuration,
  normalize,
  parseSegment,
  toISODate,
  type Destination,
  type Item,
} from "@lapso/core";

/**
 * O que muda num item ao salvar a edição do texto. O texto passa pelo parser,
 * mas só o que ele achou muda: sem data nem hora, o item fica onde estava.
 */
export function editPatch(item: Item, text: string, now: Date): Partial<Item> {
  const p = parseSegment(text.trim(), now);
  const patch: Partial<Item> = { title: p.title.trim() || item.title, userEdited: true };

  // Tarefa é o que o parser supõe sem pista; um tipo mais preciso vale, o contrário não.
  if (item.type === "task" && p.type !== "task") patch.type = p.type;

  // "15h" sozinho o parser põe em hoje; aí o item fica no dia que já tinha.
  const onlyTime = p.time && p.date === toISODate(now) && !/\bhoje\b/.test(normalize(text));
  const date = onlyTime && item.date ? item.date : p.date;
  if (date && date !== item.date) patch.date = date;
  if (p.time && p.time !== item.time) patch.time = p.time;
  if (p.moment) patch.moment = p.moment;
  else if (p.time) patch.moment = null;

  // O parser dá 1h a todo evento com hora; isso não é a pessoa pedindo 1h.
  const assumed = p.type === "event" && p.time !== null && p.durationMin === 60;
  if (p.durationMin !== null && !assumed) patch.durationMin = p.durationMin;
  if (p.leadMin !== null) patch.leadMin = p.leadMin;

  if (item.inInbox && destinationOf({ ...item, ...patch, inInbox: false }, toISODate(now)) !== "inbox") patch.inInbox = false;
  return patch;
}

/** Para onde o item vai. Quem editou tem certeza do que escreveu. */
export const destinationOf = (item: Item, today: string): Destination =>
  item.inInbox ? "inbox" : destinationFor({ ...item, confidence: 1 }, today);

/** O que o Lapso entendeu, embaixo do campo: "Evento · amanhã · 09:00 · Casa → Próximos". */
export function describe(item: Item, today: string): string {
  const parts = [
    TYPE_LABEL[item.type],
    item.date && formatDay(item.date, today),
    item.time ?? item.moment,
    item.durationMin && item.durationMin !== 60 && formatDuration(item.durationMin),
    item.area && item.area[0]!.toUpperCase() + item.area.slice(1),
  ].filter(Boolean);
  return `${parts.join(" · ")} → ${DESTINATION_LABEL[destinationOf(item, today)]}`;
}

/** "15h", "9:30" ou "meio-dia" viram "HH:MM"; o resto, `null`. */
export function parseTime(text: string, now: Date): string | null {
  return text.trim() ? parseSegment(`x ${text}`, now).time : null;
}

/** "40 min", "1h30", "2 horas" ou "45" viram minutos; o resto, `null`. */
export function parseDuration(text: string): number | null {
  const m = /^(?:(\d+)\s*h(?:oras?)?\s*(\d+)?|(\d+))\s*(?:m|min|minutos?)?$/.exec(normalize(text.trim()));
  if (!m) return null;
  const min = m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] ?? 0);
  return min > 0 && min <= 24 * 60 ? min : null;
}
