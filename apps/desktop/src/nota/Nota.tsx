import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { Item } from "@lapso/core";
import { ItemGoneError, toggleDone, undo } from "../lib/actions";
import { loadItems, notifyChanged, onChanged } from "../lib/db";
import { buildView, focusText, remainingToday } from "../lib/views";

type End = "start" | "end";

/** O que o Rust manda: ele move a janela, e aqui só se desenha. */
interface View {
  side: End;
  tab: boolean;
  drag: boolean;
  pinned: boolean;
  stow: boolean;
  pull: [End | null, End | null];
}

// As mesmas medidas de `nota.rs` e de `.nota` no styles.css.
const MARGIN = 12;
const CARD_W = 300;
const TAB = { w: 44, h: 128 };
/** A janela só encolhe depois que a nota terminou de virar aba. */
const FOLD_MS = 360;
const DRAG_PX = 5;
/** O item é riscado no lugar e só depois desce. */
const STRIKE_MS = 480;
const NOTICE_MS = 5000;
/** Volta do anel da aba, com raio 10. */
const RING = 62.8;

const call = (cmd: string, args?: Record<string, unknown>) =>
  void invoke(cmd, args).catch((error) => console.warn(`Falha em ${cmd}`, error));

const isCalm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const changed = () => void notifyChanged().catch((error) => console.warn("Falha ao avisar as outras janelas", error));

const onButton = (e: { target: EventTarget }) => e.target instanceof Element && !!e.target.closest(".nota-btn");

/** Nota do dia: a lista de hoje numa janela que gruda nas bordas. */
export function Nota() {
  const [view, setView] = useState<View>({ side: "end", tab: false, drag: false, pinned: true, stow: false, pull: [null, null] });
  /** Espiando: aberta só enquanto o mouse está em cima. */
  const [peek, setPeek] = useState(false);
  const [height, setHeight] = useState(200);
  const [{ items, now }, setState] = useState<{ items: Item[]; now: Date }>(() => ({ items: [], now: new Date() }));
  const full = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const hover = useRef<number>(undefined);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number>(undefined);
  /** A ordem de antes do clique, enquanto o item é riscado. */
  const [held, setHeld] = useState<string[] | null>(null);
  const heldTimer = useRef<number>(undefined);
  /** Gravações em andamento: uma leitura no meio delas traria o estado antigo. */
  const writing = useRef(0);
  const ul = useRef<HTMLUListElement>(null);
  const tops = useRef(new Map<string, number>());

  const load = useCallback(
    () =>
      loadItems().then(
        (items) => writing.current || setState({ items, now: new Date() }),
        (error) => console.warn("Falha ao ler os itens", error),
      ),
    [],
  );

  useEffect(() => {
    void load();
    const tick = setInterval(() => setState((s) => ({ ...s, now: new Date() })), 15_000);
    const unChanged = onChanged(load);
    const unView = listen<View>("nota", ({ payload }) => setView(payload));
    invoke<View>("nota_ready", { calm: isCalm() }).then(setView, (error) => console.warn("Falha ao iniciar a nota", error));
    return () => {
      clearInterval(tick);
      unChanged.then((f) => f());
      unView.then((f) => f());
    };
  }, [load]);

  useLayoutEffect(() => {
    const el = full.current!;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { side, tab, pinned } = view;
  const folded = tab && !peek;

  useEffect(() => {
    const width = CARD_W + 2 * MARGIN;
    const send = (w: number, h: number) => call("nota_area", { card: height, area: [side === "start" ? 0 : width - w, 0, w, h] });
    // Ao abrir, a área cresce antes da nota; ao guardar, só encolhe quando a animação acaba.
    if (!folded) return send(width, height + 2 * MARGIN);
    const timer = setTimeout(() => send(TAB.w + MARGIN, TAB.h + 2 * MARGIN), FOLD_MS);
    return () => clearTimeout(timer);
  }, [folded, side, height]);

  useEffect(() => {
    if (!tab) setPeek(false);
  }, [tab]);

  const hoverTo = (open: boolean, ms: number) => {
    clearTimeout(hover.current);
    if (tab && !press.current) hover.current = window.setTimeout(() => setPeek(open), ms);
  };

  const stow = () => {
    clearTimeout(hover.current);
    setPeek(false);
    call("nota_tab", { on: true });
  };

  const drag = {
    onPointerDown: (e: PointerEvent) => {
      if (e.button || onButton(e)) return;
      clearTimeout(hover.current);
      e.currentTarget.setPointerCapture(e.pointerId);
      press.current = { x: e.screenX, y: e.screenY, moved: false };
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current;
      if (!p || p.moved || Math.hypot(e.screenX - p.x, e.screenY - p.y) < DRAG_PX) return;
      p.moved = true;
      call("nota_drag");
    },
    // Vale para soltar o botão e para qualquer perda da captura: a nota nunca fica presa ao cursor.
    onLostPointerCapture: () => {
      if (press.current?.moved) call("nota_drop");
      // O clique ainda precisa saber se houve arraste.
      setTimeout(() => (press.current = null));
    },
    // Clicar na aba, ou no cabeçalho de quem só espiava, deixa a nota aberta.
    onClick: (e: MouseEvent) => {
      if (tab && !press.current?.moved && !onButton(e)) call("nota_tab", { on: false });
    },
  };

  const open = remainingToday(items, now);
  const { focus, sections } = buildView("today", items, now, null);
  const done = sections.find((s) => s.id === "done")!.items;
  const behind = sections.find((s) => s.id === "behind")!.items;
  const total = open.length + done.length;
  const part = total ? done.length / total : 0;
  const next = focus ? (focus.kind === "current" ? "agora" : focus.item.time) : open.length ? "hoje" : total ? "feito" : "livre";
  const rows = [...open, ...done];
  if (held) {
    const at = (i: Item) => (held.includes(i.id) ? held.indexOf(i.id) : held.length);
    rows.sort((a, b) => at(a) - at(b));
  }

  // Quem mudou de lugar desliza até o novo, e quem chegou aparece.
  const order = rows.map((i) => i.id).join();
  useLayoutEffect(() => {
    const before = tops.current;
    tops.current = new Map();
    for (const li of ul.current!.querySelectorAll<HTMLElement>("li[data-id]")) {
      const id = li.dataset.id!;
      const top = li.offsetTop;
      tops.current.set(id, top);
      if (!before.size || isCalm()) continue;
      const was = before.get(id);
      const from = was === undefined ? { opacity: 0, transform: "translateY(14px) scale(0.96)" } : { transform: `translateY(${was - top}px)` };
      if (was !== top) li.animate([from, {}], { duration: 420, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" });
    }
  }, [order]);

  const say = (message: string) => {
    setNotice(message);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), NOTICE_MS);
  };

  const toggle = async (item: Item) => {
    const doing = item.status === "open";
    setHeld(rows.map((i) => i.id));
    clearTimeout(heldTimer.current);
    heldTimer.current = window.setTimeout(() => setHeld(null), isCalm() ? 0 : STRIKE_MS);
    const marked: Item = { ...item, status: doing ? "done" : "open", completedAt: doing ? new Date().toISOString() : null };
    setState((s) => ({ ...s, items: s.items.map((i) => (i.id === item.id ? marked : i)) }));
    writing.current++;
    try {
      await toggleDone(item);
    } catch (error) {
      say(error instanceof ItemGoneError ? "Esse item foi atualizado pela IA." : "Não foi possível salvar. Tente de novo.");
    } finally {
      writing.current--;
    }
    void load();
    changed();
  };

  const undoLast = async () => {
    try {
      say((await undo()) ? "Desfeito" : "Nada pra desfazer");
      changed();
    } catch {
      say("Não foi possível desfazer");
    }
  };

  const state = [
    side,
    folded && "folded",
    view.drag && "drag",
    view.stow && "stow",
    view.pull[0] && `pull-x-${view.pull[0]}`,
    view.pull[1] && `pull-y-${view.pull[1]}`,
  ];

  return (
    <main
      className={["nota", ...state].filter(Boolean).join(" ")}
      style={folded ? { width: TAB.w, height: TAB.h } : { width: CARD_W, height }}
      onPointerEnter={(e) => e.pointerType === "mouse" && hoverTo(true, 110)}
      onPointerLeave={() => hoverTo(false, 320)}
      onKeyDown={(e) => {
        if (!e.ctrlKey || e.shiftKey || e.key.toLowerCase() !== "z") return;
        e.preventDefault();
        void undoLast();
      }}
    >
      <div className="nota-full" ref={full} inert={folded}>
        <header {...drag}>
          <h1>
            <button
              className="nota-grip"
              aria-label="Mover a nota: use as setas"
              onKeyDown={(e) => {
                if (!e.key.startsWith("Arrow")) return;
                e.preventDefault();
                call("nota_arrow", { key: e.key });
              }}
            >
              <b>Hoje</b>
              {total > 0 && <span>{open.length ? `${done.length} de ${total}` : "tudo feito"}</span>}
            </button>
          </h1>
          <button className="nota-btn nota-pin" aria-label="Manter por cima" title="Manter por cima" aria-pressed={pinned} onClick={() => call("nota_pin", { on: !pinned })}>
            <svg className="i" viewBox="0 0 16 16">
              <path d="M5.5 2h5M6.3 2v4L4 9h8L9.7 6V2M8 9v5" />
            </svg>
          </button>
          <button className="nota-btn" aria-label="Guardar na borda" title="Guardar na borda" onClick={stow}>
            <svg className="i" viewBox="0 0 16 16">
              <path d="M3 8h7M7 5l3 3-3 3M13 3v10" />
            </svg>
          </button>
        </header>
        <div className="nota-prog" aria-hidden>
          <i style={{ transform: `scaleX(${part})` }} />
        </div>
        <ul ref={ul}>
          {rows.map((item) => {
            const past = done.includes(item);
            const current = item === focus?.item;
            return (
              <li key={item.id} data-id={item.id} className={past ? "done" : current && focus!.kind === "current" ? "now" : undefined}>
                {item.type === "event" && item.status === "open" ? (
                  <i className="evbar" />
                ) : (
                  <button
                    className="nota-check"
                    role="checkbox"
                    aria-checked={item.status === "done"}
                    aria-label={`Concluir ${item.title}`}
                    onClick={() => void toggle(item)}
                  >
                    <span>
                      <svg className="i" viewBox="0 0 12 12">
                        <path d="M2 6.5l3 3 5-7" />
                      </svg>
                    </span>
                  </button>
                )}
                <span className="ti">{item.title}</span>
                <span className="tm">{past ? "" : current ? focusText(focus!, now) : item.time}</span>
              </li>
            );
          })}
          {!total && <li className="empty">Nada pra hoje ainda.</li>}
        </ul>
        {behind.length > 0 && (
          <button
            className="nota-behind"
            onClick={() => {
              void emit("notice", { action: "open", item: behind[0]!.id });
              call("show_main");
            }}
          >
            {behind.length} de outros dias
          </button>
        )}
        <p className="nota-notice" role="status">
          {notice}
        </p>
      </div>
      {/* Sem `inert`: a aba continua com a captura do mouse enquanto vira nota. */}
      <button className="nota-tab" aria-label="Abrir a nota do dia" tabIndex={folded ? 0 : -1} aria-hidden={!folded} {...drag}>
        <svg viewBox="0 0 26 26" aria-hidden>
          <circle cx="13" cy="13" r="10" />
          <circle cx="13" cy="13" r="10" strokeDasharray={RING} strokeDashoffset={RING * (1 - part)} />
        </svg>
        <span>{next}</span>
      </button>
    </main>
  );
}
