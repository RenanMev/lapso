import type { ReactNode } from "react";
import { formatDuration, type Item } from "@lapso/core";
import { dayHeading, dayName, dayText, nextDays, type Section } from "../lib/views";
import { DAY_LIMIT_MIN, busyMin, type Relief } from "../lib/week";
import { Icon } from "./Icon";
import type { Drag } from "./useDrag";

interface Props {
  sections: Section[];
  items: Item[];
  now: Date;
  today: string;
  drag: Drag | null;
  renderItem: (item: Item) => ReactNode;
}

export function Week({ sections, items, now, today, drag, renderItem }: Props) {
  const days = nextDays(now);
  const revealed = sections.find((s) => s.revealed)?.id;
  if (revealed) days.push(revealed);

  return (
    <div className="list week" role="listbox" aria-multiselectable aria-label="Próximos">
      {days.map((date) => {
        const list = sections.find((s) => s.id === date)?.items ?? [];
        const min = busyMin(items, date);
        const target = drag?.over?.day === date;
        const after = target ? busyMin(items.map((i) => (drag.items.some((d) => d.id === i.id) ? { ...i, date } : i)), date) : min;
        return (
          <section
            key={date}
            data-day={date}
            role="group"
            aria-label={dayText(date, today)}
            className={[after > DAY_LIMIT_MIN && "full", target && "target"].filter(Boolean).join(" ") || undefined}
          >
            <div className="week-day">
              {date === revealed ? dayText(date, today) : dayHeading(date, today)}
              <span>
                {min ? formatDuration(min) : "livre"}
                {target && ` → ${formatDuration(after)}`}
              </span>
            </div>
            <div className="week-bar">
              <i style={{ width: `${Math.min(1, after / DAY_LIMIT_MIN) * 100}%` }} />
            </div>
            {date === revealed && <div className="search-reveal">Aberto pela busca · além de 7 dias</div>}
            {list.map(renderItem)}
            {target && <div className="drop-here">Soltar aqui</div>}
          </section>
        );
      })}
    </div>
  );
}

interface TipProps {
  relief: Relief;
  items: Item[];
  today: string;
  onMove: () => void;
  onIgnore: () => void;
}

export function WeekTip({ relief: { item, from, to }, items, today, onMove, onIgnore }: TipProps) {
  const day = dayName(from, today);
  const target = `pra ${dayName(to, today)}`;
  return (
    <div className="week-tip" role="status">
      <Icon name="cal" />
      <span>
        {day[0]!.toUpperCase() + day.slice(1)} já tem {formatDuration(busyMin(items, from))}. Quer passar “{item.title}” {target}?
      </span>
      <button className="btn" onClick={onMove}>
        Passar {target}
      </button>
      <button className="btn" onClick={onIgnore}>
        Deixar assim
      </button>
    </div>
  );
}
