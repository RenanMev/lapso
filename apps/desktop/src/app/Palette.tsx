import { useState } from "react";
import { Command } from "cmdk";
import { TYPE_LABEL, type Item } from "@lapso/core";
import { VIEWS, type View } from "../lib/views";
import { Icon, type IconName } from "./Icon";
import { VIEW_ICON } from "./Sidebar";

const GROUPS = ["Geral", "Ir para", "Item", "Ajustes"] as const;

export interface PaletteAction {
  id: string;
  label: string;
  icon: IconName;
  keys?: string;
  group: (typeof GROUPS)[number];
  run: () => void;
}

interface Props {
  actions: PaletteAction[];
  items: Item[];
  onPickItem: (item: Item) => void;
  onClose: () => void;
}

/** Ctrl+K: todas as ações com seus atalhos, mais busca nos itens. */
export function Palette({ actions, items, onPickItem, onClose }: Props) {
  const [query, setQuery] = useState("");
  const run = (fn: () => void) => {
    onClose();
    fn();
  };
  return (
    <div className="pal-wrap" onMouseDown={onClose}>
      <div className="pal" onMouseDown={(e) => e.stopPropagation()}>
        <Command
          label="Paleta de comandos"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        >
          <Command.Input autoFocus value={query} onValueChange={setQuery} placeholder="Digite um comando ou busque…" />
          <Command.List>
            <Command.Empty>Nada encontrado</Command.Empty>
            {GROUPS.map((g) => {
              const list = actions.filter((a) => a.group === g);
              if (!list.length) return null;
              return (
                <Command.Group key={g} heading={g}>
                  {list.map((a) => (
                    <Command.Item key={a.id} value={`${g} ${a.label}`} onSelect={() => run(a.run)}>
                      <Icon name={a.icon} />
                      {a.label}
                      {a.keys && <span className="k">{a.keys}</span>}
                    </Command.Item>
                  ))}
                </Command.Group>
              );
            })}
            {query.trim() && items.length > 0 && (
              <Command.Group heading="Itens">
                {items.map((i) => (
                  <Command.Item key={i.id} value={`${i.title} ${i.raw} ${i.id}`} onSelect={() => run(() => onPickItem(i))}>
                    <Icon name="search" />
                    <span className="ti">{i.title}</span>
                    <span className="k">{TYPE_LABEL[i.type]}</span>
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
  VIEWS.map((v) => ({
    id: `go-${v.id}`,
    label: v.label,
    icon: VIEW_ICON[v.id],
    keys: v.keys,
    group: "Ir para",
    run: () => go(v.id),
  }));
