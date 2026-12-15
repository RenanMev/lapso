import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export interface MenuEntry {
  id: string;
  label: string;
  keys?: string;
  run?: () => void;
  /** Abre uma segunda lista no lugar da primeira (dias, áreas). */
  sub?: MenuEntry[];
  /** Marca a opção atual numa segunda lista. */
  current?: boolean;
  /** Campo no topo da segunda lista: o texto vira uma ação, ou `null` quando não deu para entender. */
  input?: { placeholder: string; parse: (text: string) => (() => void) | null };
}

interface Props {
  label: string;
  entries: MenuEntry[];
  /** Ponto onde o menu abre: o clique direito ou o canto do item. */
  at: { x: number; y: number };
  /** Abre direto numa segunda lista; aí `Esc` fecha em vez de voltar. */
  open?: string;
  onClose: () => void;
}

const GAP = 6;
const TITLEBAR = 38;

/** Menu do item: clique direito, `Shift+F10` ou a tecla de menu. Setas navegam, `Esc` fecha. */
export function ItemMenu({ label, entries, at, open, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [subId, setSubId] = useState(open ?? null);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const parent = entries.find((e) => e.id === subId);
  const list = parent?.sub ?? entries;
  const input = parent?.input;

  // Antes do efeito que põe o foco no menu: aqui ainda é de quem o abriu.
  useLayoutEffect(() => {
    const trigger = document.activeElement;
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current!;
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(GAP, Math.min(at.x, window.innerWidth - width - GAP))}px`;
    const fits = at.y + height <= window.innerHeight - GAP;
    el.style.top = `${fits ? at.y : Math.max(TITLEBAR, window.innerHeight - height - GAP)}px`;
    const current = el.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    (el.querySelector("input") ?? current ?? el.querySelector("button"))?.focus();
  }, [at, subId]);

  const choose = (entry: MenuEntry) => {
    if (entry.sub) {
      setText("");
      setInvalid(false);
      return setSubId(entry.id);
    }
    onClose();
    entry.run?.();
  };

  const back = () => (parent && !open ? setSubId(null) : onClose());

  const onKeyDown = (e: React.KeyboardEvent) => {
    // O menu responde sozinho: os atalhos da lista não disparam por trás dele.
    e.stopPropagation();
    const buttons = [...ref.current!.querySelectorAll<HTMLElement>("input, button")];
    const idx = buttons.indexOf(document.activeElement as HTMLElement);
    const focus = (n: number) => buttons[(n + buttons.length) % buttons.length]?.focus();
    const entry = list[idx - (input ? 1 : 0)];
    if (e.target instanceof HTMLInputElement) {
      // No campo, as letras e as setas de lado são do texto.
      if (e.key === "Enter") {
        e.preventDefault();
        const run = input!.parse(text);
        if (!run) return setInvalid(true);
        onClose();
        run();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Escape", "Tab"].includes(e.key)) return;
    }
    const keys: Record<string, (() => void) | undefined> = {
      ArrowDown: () => focus(idx + 1),
      ArrowUp: () => focus(idx - 1),
      Home: () => focus(0),
      End: () => focus(-1),
      ArrowRight: entry?.sub ? () => choose(entry) : undefined,
      ArrowLeft: parent && !open ? () => setSubId(null) : undefined,
      Escape: back,
      Tab: onClose,
    };
    const fn = keys[e.key];
    if (!fn) return;
    e.preventDefault();
    fn();
  };

  return (
    <div
      className="menu-wrap"
      onMouseDown={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        ref={ref}
        className="menu"
        role="menu"
        aria-label={parent ? parent.label : label}
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={onKeyDown}
      >
        {parent && <div className="menu-head">{parent.label}</div>}
        {input && (
          <input
            className="menu-input"
            value={text}
            placeholder={input.placeholder}
            aria-label={parent.label}
            aria-invalid={invalid}
            onChange={(e) => {
              setText(e.target.value);
              setInvalid(false);
            }}
          />
        )}
        {list.map((entry) => (
          <button
            key={entry.id}
            role={parent ? "menuitemradio" : "menuitem"}
            aria-checked={parent ? !!entry.current : undefined}
            aria-haspopup={entry.sub ? "menu" : undefined}
            tabIndex={-1}
            onClick={() => choose(entry)}
            onMouseMove={(e) => e.currentTarget.focus()}
          >
            <span className="ti">{entry.label}</span>
            {entry.current && <Icon name="check" />}
            {entry.keys && <span className="k">{entry.keys}</span>}
            {entry.sub && <span className="more">›</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
