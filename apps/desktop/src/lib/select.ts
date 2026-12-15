/** Seleção de vários itens, por id e na ordem da tela. */
export interface Marks {
  ids: ReadonlySet<string>;
  /** Onde começou o trecho que o Shift está estendendo. */
  anchor: string | null;
}

export const NO_MARKS: Marks = { ids: new Set(), anchor: null };

const range = (order: string[], a: string, b: string) => {
  const [from, to] = [order.indexOf(a), order.indexOf(b)].sort((x, y) => x - y) as [number, number];
  return from < 0 ? [b] : order.slice(from, to + 1);
};

/** Leva o trecho até `to`: voltar com o Shift encolhe, e o que foi marcado fora dele continua. */
export function extend(order: string[], marks: Marks, cursor: string, to: string): Marks {
  const anchor = marks.anchor && order.includes(marks.anchor) ? marks.anchor : cursor;
  const ids = new Set(marks.ids);
  for (const id of range(order, anchor, cursor)) ids.delete(id);
  for (const id of range(order, anchor, to)) ids.add(id);
  return { ids, anchor };
}

export function toggle(marks: Marks, id: string): Marks {
  const ids = new Set(marks.ids);
  if (!ids.delete(id)) ids.add(id);
  return { ids, anchor: null };
}
