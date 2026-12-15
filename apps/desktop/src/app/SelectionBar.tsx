import { keysOf } from "../lib/shortcuts";

export interface SelectionAction {
  /** O id do atalho, para mostrar as teclas. */
  id: string;
  label: string;
  /** `at`: o canto do botão, para abrir um menu ali. */
  run: (at: { x: number; y: number }) => void;
}

/** Com dois ou mais itens selecionados: quantos são e o que dá para fazer com todos. */
export function SelectionBar({ count, actions }: { count: number; actions: SelectionAction[] }) {
  return (
    <div className="selbar" role="toolbar" aria-label="Ações para os selecionados">
      <span role="status">{count} selecionados</span>
      {actions.map(({ id, label, run }) => (
        <button
          key={id}
          className="btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            run({ x: r.left, y: r.top });
          }}
        >
          {label} <span className="k">{keysOf(id).split(" · ")[0]}</span>
        </button>
      ))}
    </div>
  );
}
