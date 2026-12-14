import { useRef, useState } from "react";
import { SHORTCUT_GROUPS, filterShortcuts } from "../lib/shortcuts";
import { useDialogFocus } from "./useDialogFocus";

interface Props {
  /** O atalho global de captura, que a pessoa pode ter trocado em Ajustes. */
  global: string;
  onClose: () => void;
}

/** `?` ou `Ctrl+/`: todos os atalhos, com um campo para filtrar. */
export function Shortcuts({ global, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  useDialogFocus(ref);
  const list = filterShortcuts(query);

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="dialog shortcuts"
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Atalhos"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <h2>Atalhos</h2>
        <input
          className="shortcuts-filter"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtrar: copiar, adiar…"
          aria-label="Filtrar atalhos"
        />
        <p className="shortcuts-global">
          De qualquer app, <span className="k">{global}</span> abre a barra de captura.
        </p>
        {SHORTCUT_GROUPS.map((group) => {
          const rows = list.filter((s) => s.group === group);
          if (!rows.length) return null;
          return (
            <section key={group}>
              <h3>{group}</h3>
              <dl>
                {rows.map((s) => (
                  <div key={s.id}>
                    <dt>{s.label}</dt>
                    <dd className="k">{s.keys}</dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
        {!list.length && <p className="shortcuts-empty">Nenhum atalho com “{query}”.</p>}
      </div>
    </div>
  );
}
