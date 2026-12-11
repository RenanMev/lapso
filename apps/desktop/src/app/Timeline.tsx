import { formatDuration, type Item } from "@lapso/core";
import { timeline } from "../lib/timeline";

const HOUR = 52;

export function Timeline({ items, now, onPlan }: { items: Item[]; now: Date; onPlan: () => void }) {
  const { from, to, blocks, free, freeMin } = timeline(items, now);
  const current = now.getHours() * 60 + now.getMinutes();
  const y = (min: number) => ((min - from) / 60) * HOUR;
  const span = (start: number, end: number) => ({ top: y(start) + 1, height: y(end) - y(start) - 2 });

  return (
    <aside className="timeline" aria-label="Linha do tempo">
      <div className="tl-head">
        <span>Seu dia</span>
        {freeMin > 0 && <span>{formatDuration(freeMin)} livre</span>}
      </div>
      <div className="tl-day" style={{ height: y(to) }}>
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
              className={`tl-item t-${item.type}${start <= current ? " now" : ""}`}
              style={{ ...span(start, end), left: `${(lane / lanes) * 100}%`, width: `calc(${100 / lanes}% - 2px)` }}
              title={`${item.time} ${item.title}`}
            >
              <span className="dot" />
              <span className="ti">
                {item.title}
                <small>{item.time}</small>
              </span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
