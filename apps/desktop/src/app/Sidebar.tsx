import { useSyncExternalStore } from "react";
import { AREAS, type Area } from "@lapso/core";
import { aiState } from "../lib/ai";
import { VIEWS, type View } from "../lib/views";

interface Props {
  view: View;
  area: Area | null;
  counts: Record<View, number>;
  shortcut: string;
  onView: (v: View) => void;
  onArea: (a: Area | null) => void;
  onCapture: () => void;
  onSettings: () => void;
}

const Keys = ({ keys }: { keys: string }) => (
  <span className="keys">
    {keys.split(/[\s+]/).filter(Boolean).map((k, i) => (
      <kbd key={i}>{k}</kbd>
    ))}
  </span>
);

function AiStatus() {
  const s = useSyncExternalStore(aiState.subscribe, aiState.get);
  const [led, text] =
    s.kind === "off"
      ? ["off", "IA desligada · só parser local"]
      : s.kind === "working"
        ? ["warn", `IA processando ${s.pending}`]
        : s.kind === "offline"
          ? ["warn", `Sem conexão · ${s.pending} na fila`]
          : ["", "Tudo processado"];
  return (
    <div className="status-line" title="Status da IA e da fila local">
      <span className={`led ${led}`} />
      {text}
    </div>
  );
}

export function Sidebar({ view, area, counts, shortcut, onView, onArea, onCapture, onSettings }: Props) {
  return (
    <nav className="sidebar" aria-label="Navegação">
      <div className="brand">
        <img src="/icon.png" width={18} height={18} alt="" />
        Lapso
      </div>
      {VIEWS.map((v) => (
        <button key={v.id} className={`nav-item${view === v.id ? " active" : ""}`} onClick={() => onView(v.id)}>
          {v.label}
          {counts[v.id] > 0 && <span className="count">{counts[v.id]}</span>}
          <Keys keys={v.keys} />
        </button>
      ))}

      <div className="nav-label">Áreas</div>
      <button className={`nav-item${area === null ? " active" : ""}`} onClick={() => onArea(null)}>
        Todas
      </button>
      {AREAS.map((a) => (
        <button key={a} className={`nav-item${area === a ? " active" : ""}`} onClick={() => onArea(a)}>
          {a[0]!.toUpperCase() + a.slice(1)}
        </button>
      ))}

      <div className="sidebar-bottom">
        <button className="capture-btn" onClick={onCapture}>
          Capturar
          <Keys keys={shortcut} />
        </button>
        <button className="nav-item" onClick={onSettings}>
          Configurações
        </button>
        <AiStatus />
      </div>
    </nav>
  );
}
