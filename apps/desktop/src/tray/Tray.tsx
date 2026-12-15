import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { toISODate, type Item } from "@lapso/core";
import { ItemGoneError, toggleDone, undo } from "../lib/actions";
import { loadItems, notifyChanged, onChanged } from "../lib/db";
import { buildView, dayText, focusText, inboxCount, remainingToday } from "../lib/views";

const ROWS = 4;
const NOTICE_MS = 6000;

/** Leva à janela principal, que mostra o item ou o Inbox. O painel fecha ao perder o foco. */
const openMain = (action: "open" | "inbox", item: string | null = null) => {
  void emit("notice", { action, item });
  void invoke("show_main");
};

/** Painel da bandeja. Quem abre, posiciona e fecha ao clicar fora é o Rust. */
export function Tray() {
  const [state, setState] = useState<{ items: Item[] | null; now: Date }>(() => ({ items: null, now: new Date() }));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** `undo`: ainda dá para desfazer o que acabou de ser concluído aqui. */
  const [notice, setNotice] = useState<{ msg: string; undo: boolean } | null>(null);
  const timer = useRef<number>(undefined);

  const load = useCallback(
    () =>
      loadItems().then(
        (items) => setState({ items, now: new Date() }),
        (error) => console.warn("Falha ao ler os itens", error),
      ),
    [],
  );

  useEffect(() => {
    void load();
    const tick = setInterval(() => setState((s) => ({ ...s, now: new Date() })), 15_000);
    const unChanged = onChanged(load);
    const unFocus = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (!payload) return;
      // Cada abertura começa do primeiro item, sem um botão clicado antes segurando o Enter.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      setSelectedId(null);
      void load();
    });
    return () => {
      clearInterval(tick);
      unChanged.then((f) => f());
      unFocus.then((f) => f());
    };
  }, [load]);

  const { items, now } = state;
  const today = toISODate(now);
  const list = items ? remainingToday(items, now) : [];
  const rows = list.slice(0, ROWS);
  const selected = rows.find((i) => i.id === selectedId) ?? rows[0];
  const focus = items && buildView("today", items, now, null).focus;
  const inbox = items ? inboxCount(items) : 0;
  const more = list.length - ROWS;

  const say = (msg: string, canUndo = false) => {
    setNotice({ msg, undo: canUndo });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(null), NOTICE_MS);
  };

  const changed = () => void notifyChanged().catch((error) => console.warn("Falha ao avisar a janela principal", error));

  const finish = async (item: Item) => {
    const at = list.indexOf(item);
    setSelectedId((list[at + 1] ?? list[at - 1])?.id ?? null);
    // Sai da lista já: um segundo X logo em seguida vale para o próximo.
    setState((s) => ({ ...s, items: s.items && s.items.filter((i) => i.id !== item.id) }));
    try {
      say(await toggleDone(item), true);
      changed();
    } catch (error) {
      say(error instanceof ItemGoneError ? "Esse item foi atualizado pela IA." : "Não foi possível salvar. Tente de novo.");
      void load();
    }
  };

  const undoLast = async () => {
    setNotice(null);
    try {
      say((await undo()) ? "Desfeito" : "Nada pra desfazer");
      changed();
    } catch {
      say("Não foi possível desfazer");
    }
  };

  const onKey = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (key === "escape") return void getCurrentWindow().hide();
    if (e.ctrlKey || e.metaKey) {
      if (key === "z" && !e.shiftKey && notice?.undo) {
        e.preventDefault();
        void undoLast();
      }
      return;
    }
    if (e.altKey || !selected) return;
    const step = { j: 1, arrowdown: 1, k: -1, arrowup: -1 }[key];
    if (step) {
      e.preventDefault();
      setSelectedId((rows[rows.indexOf(selected) + step] ?? selected).id);
    } else if (key === "x" && !e.repeat) {
      void finish(selected);
    } else if (key === "enter" && !(e.target instanceof Element && e.target.closest("button"))) {
      openMain("open", selected.id);
    }
  };
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <main className="tray">
      <header>
        <h1>Hoje</h1>
        <span>{dayText(today, today)}</span>
        {more > 0 && <span className="more">e mais {more}</span>}
      </header>
      <ul>
        {rows.map((item) => (
          <li
            key={item.id}
            className={`r t-${item.type}${item === selected ? " sel" : ""}`}
            aria-current={item === selected || undefined}
            // Quem arrastou para marcar o texto quer copiar, não abrir.
            onClick={() => !window.getSelection()?.toString() && openMain("open", item.id)}
          >
            <span className="tm">{item.time}</span>
            {item.type === "event" ? (
              <span className="mark">
                <i className="evbar" />
              </span>
            ) : (
              <button
                className="mark"
                aria-label={`Concluir ${item.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void finish(item);
                }}
              >
                <span className="cb" />
              </button>
            )}
            <span className="ti">{item.title}</span>
            {item === focus?.item && <span className="end">{focusText(focus, now)}</span>}
          </li>
        ))}
        {items && !list.length && <li className="empty">Nada mais pra hoje.</li>}
      </ul>
      <div className="tray-acts">
        <button className="btn primary" onClick={() => invoke("show_capture")}>
          Capturar
        </button>
        <button className="btn" onClick={() => invoke("show_main")}>
          Abrir o Lapso
        </button>
      </div>
      <footer role="status">
        {notice ? (
          <>
            {notice.msg}
            {notice.undo && (
              <>
                {" · "}
                <button onClick={() => void undoLast()}>
                  Desfazer <span className="k">Ctrl Z</span>
                </button>
              </>
            )}
          </>
        ) : inbox ? (
          <button onClick={() => openMain("inbox")}>{inbox} no Inbox esperando você</button>
        ) : (
          "Inbox zerado"
        )}
      </footer>
    </main>
  );
}
