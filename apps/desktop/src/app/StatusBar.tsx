import { useSyncExternalStore } from "react";
import { aiState } from "../lib/ai";
import { keysOf } from "../lib/shortcuts";
import type { View } from "../lib/views";

interface Props {
  shortcut: string;
  view: View;
  /** Há vários itens selecionados. */
  grouped: boolean;
  onCapture: () => void;
  onPalette: () => void;
  onShortcuts: () => void;
}

const first = (id: string) => keysOf(id).split(" · ")[0];

export function StatusBar({ shortcut, view, grouped, onCapture, onPalette, onShortcuts }: Props) {
  const s = useSyncExternalStore(aiState.subscribe, aiState.get);
  const text =
    s.kind === "off"
      ? "só parser local"
      : s.kind === "working"
        ? `IA processando ${s.pending}`
        : s.kind === "offline"
          ? `${s.pending} na fila da IA`
          : "tudo processado";
  return (
    <footer className="status">
      {grouped ? (
        <>
          <span>
            <span className="k">Shift J K</span> estender
          </span>
          <span>
            <span className="k">{keysOf("mark")}</span> marcar
          </span>
          <span>
            <span className="k">{keysOf("mark-all")}</span> todos da seção
          </span>
        </>
      ) : view === "inbox" ? (
        <>
          <span>
            <span className="k">{keysOf("choose").replace(" a ", "-")}</span> escolher
          </span>
          <span>
            <span className="k">{keysOf("enter")}</span> aceitar
          </span>
          <span>
            <span className="k">{keysOf("drop")}</span> descartar
          </span>
        </>
      ) : (
        <>
          <button onClick={onCapture} title={`De qualquer app: ${shortcut}`}>
            <span className="k">{first("capture")}</span> capturar
          </button>
          <button onClick={onPalette}>
            <span className="k">{first("palette")}</span> comandos
          </button>
          <span>
            <span className="k">J K</span> navegar
          </span>
        </>
      )}
      <button onClick={onShortcuts}>
        <span className="k">?</span> atalhos
      </button>
      <span className="r2">{text}</span>
    </footer>
  );
}
