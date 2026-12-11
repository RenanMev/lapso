import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { toISODate, type Item } from "@lapso/core";
import { loadItems, onChanged } from "../lib/db";
import { buildView, dayText, focusText, inboxCount, remainingToday } from "../lib/views";

const ROWS = 4;

/** Painel da bandeja. Quem abre, posiciona e fecha ao clicar fora é o Rust. */
export function Tray() {
  const [state, setState] = useState<{ items: Item[] | null; now: Date }>(() => ({ items: null, now: new Date() }));

  useEffect(() => {
    const win = getCurrentWindow();
    const load = () =>
      loadItems().then(
        (items) => setState({ items, now: new Date() }),
        (error) => console.warn("Falha ao ler os itens", error),
      );
    void load();
    const tick = setInterval(() => setState((s) => ({ ...s, now: new Date() })), 15_000);
    const unChanged = onChanged(load);
    const unFocus = win.onFocusChanged(({ payload }) => payload && load());
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && win.hide();
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(tick);
      unChanged.then((f) => f());
      unFocus.then((f) => f());
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const { items, now } = state;
  const today = toISODate(now);
  const list = items ? remainingToday(items, now) : [];
  const focus = items && buildView("today", items, now, null).focus;
  const inbox = items ? inboxCount(items) : 0;
  const more = list.length - ROWS;

  return (
    <main className="tray">
      <header>
        <h1>Hoje</h1>
        <span>{dayText(today, today)}</span>
        {more > 0 && <span className="more">e mais {more}</span>}
      </header>
      <ul>
        {list.slice(0, ROWS).map((item, i) => (
          <li key={item.id} className={`r t-${item.type}${i === 0 ? " sel" : ""}`}>
            <span className="tm">{item.time}</span>
            <span className="mark">{item.type === "event" ? <i className="evbar" /> : <i className="dot" />}</span>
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
      <footer>{inbox ? `${inbox} no Inbox esperando você` : "Inbox zerado"}</footer>
    </main>
  );
}
