import { useSyncExternalStore } from "react";
import { aiState } from "../lib/ai";

interface Props {
  shortcut: string;
  onCapture: () => void;
  onPalette: () => void;
}

export function StatusBar({ shortcut, onCapture, onPalette }: Props) {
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
      <button onClick={onCapture} title={`De qualquer app: ${shortcut}`}>
        <span className="k">N N</span> capturar
      </button>
      <button onClick={onPalette}>
        <span className="k">Ctrl K</span> comandos
      </button>
      <span>
        <span className="k">J K</span> navegar
      </span>
      <span className="r2">{text}</span>
    </footer>
  );
}
