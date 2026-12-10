import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Item } from "@lapso/core";
import { addTime, clock, startTimer, timeLeft, toggleTimer } from "../lib/focus";

interface Props {
  item: Item;
  next?: Item;
  onCapture: () => void;
  onDone: () => void;
  onClose: () => void;
}

const setAlarm = (endsAt: number | null, title = "") =>
  void invoke("set_focus_alarm", { endsAt, title }).catch((e) => console.warn("Aviso do foco indisponível", e));

export function FocusMode({ item, next, onCapture, onDone, onClose }: Props) {
  const [timer, setTimer] = useState(() => startTimer(Date.now()));
  const [now, setNow] = useState(Date.now);
  const left = timeLeft(timer, now);
  const running = timer.endsAt !== null;

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => setAlarm(timer.endsAt, item.title), [timer.endsAt, item.title]);
  useEffect(() => () => setAlarm(null), []);

  const change = (next: typeof toggleTimer) => {
    setNow(Date.now());
    setTimer((t) => next(t, Date.now()));
  };

  return (
    <div className="focus">
      <button className="ghost" onClick={onClose}>
        <span className="k">Esc</span> sair do foco
      </button>
      <main>
        <div className="focus-clock">
          <svg viewBox="0 0 260 260" aria-hidden>
            <circle cx="130" cy="130" r="122" />
            <circle cx="130" cy="130" r="122" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - left / timer.totalMs} />
          </svg>
          <span className="mono" role="timer" aria-label="Tempo restante">
            {clock(left)}
          </span>
          <span role="status">{left === 0 ? "acabou o tempo" : running ? "em foco" : "pausado"}</span>
        </div>
        <h1>{item.title}</h1>
        <div className="focus-actions">
          {left > 0 && (
            <button className="btn primary" autoFocus onClick={() => change(toggleTimer)}>
              {running ? "Pausar" : "Continuar"}
            </button>
          )}
          <button className="btn" onClick={() => change(addTime)}>
            +5 min
          </button>
          <button className="btn" onClick={onDone}>
            Concluir <span className="k">X</span>
          </button>
        </div>
      </main>
      <footer>
        <span>{next && `Depois: ${next.title}, ${next.time}`}</span>
        <button onClick={onCapture}>
          Lembrou de algo? <span className="k">N N</span> anota e volta pra cá
        </button>
      </footer>
    </div>
  );
}
