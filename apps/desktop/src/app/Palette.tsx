import { Command } from "cmdk";
import { TYPE_LABEL, type Item } from "@lapso/core";
import { VIEWS, type View } from "../lib/views";

export interface PaletteAction {
  id: string;
  label: string;
  keys?: string;
  group: "Item selecionado" | "Ir para" | "App";
  run: () => void;
}

interface Props {
  actions: PaletteAction[];
  items: Item[];
  onPickItem: (item: Item) => void;
  onClose: () => void;
}

const Keys = ({ keys }: { keys: string }) => (
  <span className="keys">
    {keys.split(" ").map((k, i) => (
      <kbd key={i}>{k}</kbd>
    ))}
  </span>
);

/** Ctrl+K: todas as ações com seus atalhos, mais busca nos itens. */
export function Palette({ actions, items, onPickItem, onClose }: Props) {
  const groups = ["Item selecionado", "Ir para", "App"] as const;
  const run = (fn: () => void) => {
    onClose();
    fn();
  };
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()}>
        <Command
          label="Paleta de comandos"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        >
          <Command.Input autoFocus placeholder="Buscar itens ou ações…" />
          <Command.List>
            <Command.Empty>Nada encontrado.</Command.Empty>
            {groups.map((g) => {
              const list = actions.filter((a) => a.group === g);
              if (!list.length) return null;
              return (
                <Command.Group key={g} heading={g}>
                  {list.map((a) => (
                    <Command.Item key={a.id} value={`${g} ${a.label}`} onSelect={() => run(a.run)}>
                      {a.label}
                      {a.keys && <Keys keys={a.keys} />}
                    </Command.Item>
                  ))}
                </Command.Group>
              );
            })}
            {items.length > 0 && (
              <Command.Group heading="Itens">
                {items.map((i) => (
                  <Command.Item
                    key={i.id}
                    value={`${i.title} ${i.raw} ${i.id}`}
                    onSelect={() => run(() => onPickItem(i))}
                    className={`t-${i.type}`}
                  >
                    <span className="dot" />
                    {i.title}
                    <span className="keys" style={{ color: "var(--faint)", fontSize: 11.5 }}>
                      {TYPE_LABEL[i.type]}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}

export const viewActions = (go: (v: View) => void): PaletteAction[] =>
  VIEWS.map((v) => ({ id: `go-${v.id}`, label: v.label, keys: v.keys, group: "Ir para", run: () => go(v.id) }));
