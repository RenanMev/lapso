import { useEffect, useMemo, useRef, useState } from "react";
import { Command, defaultFilter } from "cmdk";
import { TYPE_LABEL, normalize, type Item } from "@lapso/core";
import { loadAllItems } from "../lib/db";
import { SEARCH_FILTERS, resultWhen, search, searchIndex, type SearchFilter } from "../lib/search";
import { VIEWS, type View } from "../lib/views";
import { Icon, type IconName } from "./Icon";
import { VIEW_ICON } from "./Sidebar";

const GROUPS = ["Geral", "Ir para", "Item", "Ajustes"] as const;
/** Quantos resultados aparecem: a lista fica curta, e a busca, rápida. */
const MAX_RESULTS = 50;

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
  /** Os itens da tela: quando mudam, a busca recarrega os dela. */
  items: Item[];
  today: string;
  onPickItem: (item: Item) => void;
  onToggle: (item: Item) => void;
  onCopy: (item: Item) => void;
  onMenu: (item: Item, at: { x: number; y: number }) => void;
  onClose: () => void;
}

/** Ctrl+K: todas as ações com seus atalhos, mais busca em tudo que passou pelo Lapso. */
export function Palette({ actions, items, today, onPickItem, onToggle, onCopy, onMenu, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [discarded, setDiscarded] = useState(false);
  const [value, setValue] = useState("");
  const [all, setAll] = useState(items);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    loadAllItems().then(
      (list) => active && setAll(list),
      (e) => console.warn("Falha ao carregar os concluídos", e),
    );
    return () => {
      active = false;
    };
  }, [items]);

  const index = useMemo(() => searchIndex(all), [all]);
  const typed = query.trim();
  const found = useMemo(
    () => (typed || filter !== "all" ? search(index, typed, filter, discarded) : []),
    [index, typed, filter, discarded],
  );
  const results = found.slice(0, MAX_RESULTS);
  const current = results.find((i) => i.id === value);

  const commands = useMemo(() => {
    if (filter !== "all") return [];
    if (!typed) return actions;
    return actions
      .map((a) => ({ a, score: defaultFilter(`${a.group} ${a.label}`, typed) }))
      .filter((c) => c.score > 0)
      .sort((x, y) => y.score - x.score)
      .map((c) => c.a);
  }, [actions, typed, filter]);
  // Quem digita o começo de um comando quer o comando; nos outros casos, os itens vêm antes.
  const commandFirst = !!typed && commands.some((a) => normalize(a.label).startsWith(normalize(typed)));

  // Trocar o filtro muda a lista sem mudar o texto: o primeiro resultado volta a ser o atual.
  const first = results[0]?.id;
  useEffect(() => {
    if (filter !== "all" && first) setValue(first);
  }, [filter, discarded]);

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  const showMenu = (item: Item) => {
    const r = box.current?.querySelector('[cmdk-item][data-selected="true"]')?.getBoundingClientRect();
    onMenu(item, { x: r ? r.left + 28 : 200, y: r ? r.bottom + 2 : 200 });
  };

  const pick = (item: Item) => (item.status === "discarded" ? showMenu(item) : run(() => onPickItem(item)));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const input = e.target instanceof HTMLInputElement ? e.target : null;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.altKey && /^[1-5]$/.test(e.key)) {
      e.preventDefault();
      const next = SEARCH_FILTERS[Number(e.key) - 1];
      if (next) setFilter(next.id);
      else if (filter === "done") setDiscarded((d) => !d);
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (current) showMenu(current);
    } else if (current && mod && e.key === "Enter") {
      e.preventDefault();
      onToggle(current);
    } else if (current && mod && !e.shiftKey && e.key.toLowerCase() === "c" && input?.selectionStart === input?.selectionEnd) {
      // Com texto marcado no campo, o Ctrl+C é o do campo.
      e.preventDefault();
      onCopy(current);
    }
  };

  const itemGroup = results.length > 0 && (
    <Command.Group key="items" heading="Itens">
      {results.map((i) => {
        const when = resultWhen(i, today);
        return (
          <Command.Item key={i.id} value={i.id} className={i.status === "open" ? undefined : "past"} onSelect={() => pick(i)}>
            <span className={`t-${i.type} res`}>
              <span className={i.status !== "open" ? "cb on" : i.type === "task" || i.type === "reminder" ? "cb" : "dot"} />
            </span>
            <span className="ti">{i.title}</span>
            <span className="tags">
              {when && <span className="tag">{when}</span>}
              <span className="tag">{TYPE_LABEL[i.type]}</span>
            </span>
          </Command.Item>
        );
      })}
      {found.length > MAX_RESULTS && <div className="pal-more">Mais {found.length - MAX_RESULTS}. Digite mais para achar.</div>}
    </Command.Group>
  );

  const command = (a: PaletteAction) => (
    <Command.Item key={a.id} value={`cmd-${a.id}`} onSelect={() => run(a.run)}>
      <Icon name={a.icon} />
      {a.label}
      {a.keys && <span className="k">{a.keys}</span>}
    </Command.Item>
  );

  const commandGroups = typed
    ? commands.length > 0 && (
        <Command.Group key="commands" heading="Comandos">
          {commands.map(command)}
        </Command.Group>
      )
    : GROUPS.map((g) => {
        const list = commands.filter((a) => a.group === g);
        return (
          list.length > 0 && (
            <Command.Group key={g} heading={g}>
              {list.map(command)}
            </Command.Group>
          )
        );
      });

  return (
    <div className="pal-wrap" onMouseDown={onClose}>
      <div className="pal" ref={box} onMouseDown={(e) => e.stopPropagation()}>
        <Command label="Paleta de comandos" shouldFilter={false} value={value} onValueChange={setValue} onKeyDown={onKeyDown}>
          <Command.Input autoFocus value={query} onValueChange={setQuery} placeholder="Digite um comando ou busque…" />
          {/* O foco fica no campo: pelo teclado, os filtros são Alt+1 a Alt+5. */}
          <div className="pal-filters" role="group" aria-label="Filtrar a busca" onMouseDown={(e) => e.preventDefault()}>
            {SEARCH_FILTERS.map((f, n) => (
              <button key={f.id} tabIndex={-1} aria-pressed={filter === f.id} title={`Alt ${n + 1}`} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
            {filter === "done" && (
              <button tabIndex={-1} aria-pressed={discarded} title="Alt 5" onClick={() => setDiscarded((d) => !d)}>
                Incluir descartados
              </button>
            )}
          </div>
          <Command.List>
            <Command.Empty>Nada encontrado</Command.Empty>
            {commandFirst ? [commandGroups, itemGroup] : [itemGroup, commandGroups]}
          </Command.List>
        </Command>
        {current && (
          <div className="pal-foot">
            {current.status !== "discarded" && (
              <span>
                <span className="k">Enter</span> abrir
              </span>
            )}
            <span>
              <span className="k">Ctrl Enter</span> {current.status === "open" ? "concluir" : "reabrir"}
            </span>
            <span>
              <span className="k">Ctrl C</span> copiar
            </span>
            <span>
              <span className="k">Tab</span> mais ações
            </span>
            <span>
              <span className="k">Alt 1-4</span> filtrar
            </span>
          </div>
        )}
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
