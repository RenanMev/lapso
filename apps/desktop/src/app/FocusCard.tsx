import { useEffect, useRef } from "react";
import { TYPE_LABEL } from "@lapso/core";
import type { Focus } from "../lib/views";

function minutesText(min: number): string {
  if (min < 1) return "menos de 1 min";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** "Uma coisa por vez": o item de agora em destaque, com o tempo visível. */
export function FocusCard({ focus, now, selected, onSelect }: { focus: Focus; now: Date; selected: boolean; onSelect: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const { item, kind, start, end } = focus;
  const total = end.getTime() - start.getTime();
  const elapsed = now.getTime() - start.getTime();
  const progress = kind === "current" ? Math.min(1, Math.max(0, elapsed / total)) : 0;
  const left = Math.ceil((end.getTime() - now.getTime()) / 60_000);
  const until = Math.ceil((start.getTime() - now.getTime()) / 60_000);

  return (
    <div ref={ref} className={`focus-card t-${item.type}${selected ? " selected" : ""}`} onMouseDown={onSelect}>
      <div className="focus-label">
        <span>{kind === "current" ? "AGORA" : "PRÓXIMO"}</span>
        <span style={{ color: "var(--faint)" }}>{TYPE_LABEL[item.type]}</span>
      </div>
      <div className="focus-title">{item.title}</div>
      <div className="focus-time mono">
        <span>
          {hhmm(start)}–{hhmm(end)}
        </span>
        {item.area && <span className="chip">{item.area}</span>}
        <span className="countdown">
          {kind === "current" ? `faltam ${minutesText(left)}` : `começa em ${minutesText(until)}`}
        </span>
      </div>
      {kind === "current" && (
        <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${progress * 100}%` }} />
        </div>
      )}
    </div>
  );
}
