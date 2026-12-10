import { useSyncExternalStore } from "react";
import { AREAS, type Area } from "@lapso/core";
import { aiState } from "../lib/ai";
import { VIEWS, type View } from "../lib/views";
import { Icon, type IconName } from "./Icon";

interface Props {
  view: View;
  area: Area | null;
  inboxCount: number;
  onView: (v: View) => void;
  onArea: (a: Area | null) => void;
  onPalette: () => void;
  onSettings: () => void;
}

export const VIEW_ICON: Record<View, IconName> = { today: "sun", inbox: "inbox", upcoming: "cal", notes: "note" };

function AiStatus() {
  const s = useSyncExternalStore(aiState.subscribe, aiState.get);
  const [led, text] = s.kind === "off" ? ["off", "IA desligada"] : s.kind === "offline" ? ["warn", "IA sem conexão"] : ["", "IA ligada"];
  return (
    <div className="sync">
      <span className={`dots ${led}`}>
        <i />
        <i />
        <i />
      </span>
      {text}
    </div>
  );
}

export function Sidebar({ view, area, inboxCount, onView, onArea, onPalette, onSettings }: Props) {
  return (
    <nav className="side" aria-label="Navegação">
      <button className="search" onClick={onPalette}>
        <Icon name="search" /> Buscar <span className="k">Ctrl K</span>
      </button>
      {VIEWS.map((v) => (
        <button key={v.id} className={`nav${view === v.id ? " on" : ""}`} onClick={() => onView(v.id)}>
          <Icon name={VIEW_ICON[v.id]} /> {v.label}
          {v.id === "inbox" && inboxCount > 0 && <span className="c">{inboxCount}</span>}
          <span className="k">{v.keys}</span>
        </button>
      ))}

      <div className="lbl">Áreas</div>
      {AREAS.map((a) => (
        <button
          key={a}
          className={`area ${a}${area === a ? " on" : ""}`}
          aria-pressed={area === a}
          title={area === a ? "Mostrar todas as áreas" : undefined}
          onClick={() => onArea(area === a ? null : a)}
        >
          <i />
          {a[0]!.toUpperCase() + a.slice(1)}
        </button>
      ))}

      <div className="bottom">
        <AiStatus />
        <button className="nav" onClick={onSettings}>
          <Icon name="cog" /> Ajustes <span className="k">Ctrl ,</span>
        </button>
      </div>
    </nav>
  );
}
