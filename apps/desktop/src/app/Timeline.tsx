import { formatDuration, type Item } from "@lapso/core";
import { HOUR, MIN_BLOCK, timeline, toMinutes } from "../lib/timeline";
import { durationOf } from "../lib/views";
import type { Drag } from "./useDrag";

interface Props {
  items: Item[];
  now: Date;
  drag: Drag | null;
  /** Pegou um bloco para arrastar; `grab` é a distância até o começo dele, em minutos. */
  onGrab: (e: React.MouseEvent, item: Item, grab: number) => void;
  onPlan: () => void;
}

export function Timeline({ items, now, drag, onGrab, onPlan }: Props) {
  const { from, to, blocks, free, freeMin } = timeline(items, now);
  const current = now.getHours() * 60 + now.getMinutes();
  const y = (min: number) => ((min - from) / 60) * HOUR;
  const span = (start: number, end: number) => ({ top: y(start) + 1, height: y(end) - y(start) - 2 });

  const time = drag?.over?.time;
  const start = time ? toMinutes(time) : 0;

  return (
    <aside className="timeline" aria-label="Linha do tempo">
      <div className="tl-head">
        <span>Seu dia</span>
        {freeMin > 0 && <span>{formatDuration(freeMin)} livre</span>}
      </div>
      <div className="tl-day" data-from={from} style={{ height: y(to) }}>
        {Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60).map((min) => (
          <div key={min} className="tl-hour" style={{ top: y(min) }} aria-hidden>
            <span>{(min / 60) % 24}h</span>
          </div>
        ))}
        <div className="tl-col">
          {free.map((s) => (
            <button key={s.start} className="tl-free" style={span(s.start, s.end)} title="Planejar o dia" onClick={onPlan}>
              {formatDuration(s.min)} livre
            </button>
          ))}
          <div className="tl-now" style={{ top: y(current) }} aria-hidden />
          {blocks.map(({ item, start, end, lane, lanes }) => (
            <div
              key={item.id}
              className={`tl-item t-${item.type}${start <= current ? " now" : ""}${drag?.items[0]?.id === item.id ? " dragged" : ""}`}
              style={{ ...span(start, end), left: `${(lane / lanes) * 100}%`, width: `calc(${100 / lanes}% - 2px)` }}
              title={`${item.time} ${item.title}`}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                onGrab(e, item, ((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) * 60);
              }}
            >
              <span className="dot" />
              <span className="ti">
                {item.title}
                <small>{item.time}</small>
              </span>
            </div>
          ))}
          {drag && time && (
            <div className="tl-item tl-drop" style={span(start, start + Math.max(MIN_BLOCK, durationOf(drag.items[0]!)))}>
              <span className="ti">
                <small>{time}</small> {drag.items[0]!.title}
              </span>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
