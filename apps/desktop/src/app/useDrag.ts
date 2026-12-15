import { useCallback, useEffect, useRef, useState } from "react";
import type { Item } from "@lapso/core";
import { startAt } from "../lib/timeline";

/** Onde o item vai cair: num dia de Próximos ou num horário da linha do tempo. */
export interface Over {
  day?: string;
  time?: string;
}

export interface Drag {
  items: Item[];
  over: Over | null;
}

interface Options {
  /** O arraste só começa fora daqui: dentro, o mouse continua marcando texto. */
  home?: Element;
  /** Minutos entre o começo do bloco e o ponto em que ele foi pego. */
  grab?: number;
  /** O botão foi solto sem arrastar. */
  onTap?: () => void;
}

const SLOP = 4;
const EDGE = 36;

/**
 * Arrastar com eventos do mouse: no Windows, o Tauri fica com o drag and drop do HTML.
 * O destino é achado por `data-day` (Próximos) e `data-from` (linha do tempo).
 */
export function useDrag(onDrop: (items: Item[], over: Over) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const stop = useRef(() => {});
  const at = useRef({ x: 0, y: 0 });
  const ghostEl = useRef<HTMLDivElement | null>(null);

  const place = () => {
    if (ghostEl.current) ghostEl.current.style.translate = `${at.current.x + 12}px ${at.current.y + 8}px`;
  };
  const ghost = useCallback((el: HTMLDivElement | null) => {
    ghostEl.current = el;
    place();
  }, []);

  useEffect(() => () => stop.current(), []);

  const start = (e: React.MouseEvent, items: Item[], { home, grab = 0, onTap }: Options = {}) => {
    stop.current();
    const from = { x: e.clientX, y: e.clientY };
    at.current = from;
    let over: Over | null = null;
    let timer = 0;

    const find = (): Over | null => {
      const el = document.elementFromPoint(at.current.x, at.current.y);
      const day = el?.closest<HTMLElement>("[data-day]")?.dataset.day;
      if (day) return items.some((i) => i.date !== day) ? { day } : null;
      const line = el?.closest<HTMLElement>("[data-from]");
      if (!line) return null;
      return { time: startAt(at.current.y - line.getBoundingClientRect().top, Number(line.dataset.from), grab) };
    };

    const update = () => {
      const next = find();
      if (next?.day === over?.day && next?.time === over?.time) return;
      over = next;
      setDrag({ items, over });
    };

    /** Perto da borda, a tela anda sozinha até o dia ou a hora que não aparece. */
    const scroll = () => {
      const { x, y } = at.current;
      const el = document.elementFromPoint(x, y)?.closest(".week, .timeline");
      if (!el) return;
      const r = el.getBoundingClientRect();
      const dir = (p: number, a: number, b: number) => (p < a + EDGE ? -1 : p > b - EDGE ? 1 : 0);
      el.scrollBy(dir(x, r.left, r.right) * 10, dir(y, r.top, r.bottom) * 10);
      update();
    };

    const begin = () => {
      window.getSelection()?.removeAllRanges();
      document.body.classList.add("dragging");
      timer = window.setInterval(scroll, 30);
      over = find();
      setDrag({ items, over });
    };

    const move = (e: MouseEvent) => {
      if (!e.buttons) return stop.current();
      at.current = { x: e.clientX, y: e.clientY };
      if (timer) {
        place();
        return update();
      }
      const r = home?.getBoundingClientRect();
      const left = r
        ? e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        : Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLOP;
      if (left) begin();
    };

    const up = () => {
      const dragged = timer !== 0;
      stop.current();
      if (dragged && over) drop.current(items, over);
      else if (!dragged) onTap?.();
    };

    const key = (e: KeyboardEvent) => {
      if (!timer) return;
      // Durante o arraste, nenhum atalho age por trás dele.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") stop.current();
    };

    const cancel = () => stop.current();
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancel);
    stop.current = () => {
      stop.current = () => {};
      window.clearInterval(timer);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
      document.body.classList.remove("dragging");
      setDrag(null);
    };
  };

  return { drag, start, ghost };
}
