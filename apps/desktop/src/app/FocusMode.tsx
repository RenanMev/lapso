import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { tinykeys } from "tinykeys";
import { formatDuration, type Item } from "@lapso/core";
import { getSetting, setSetting } from "../lib/db";
import {
  FOCUS_MINUTES,
  addTime,
  betterDuration,
  clock,
  isEnding,
  startTimer,
  timeLeft,
  timeSpent,
  toggleTimer,
  warnAt,
  type FocusTimer,
} from "../lib/focus";
import { durationOf } from "../lib/views";
import { Icon } from "./Icon";

interface Props {
  item: Item;
  next?: Item;
  onCapture: () => void;
  /** Guarda os segundos de foco desde a última vez. */
  onSpent: (sec: number) => Promise<void>;
  /** Devolve se o item foi mesmo concluído. */
  onDone: () => Promise<boolean>;
  onDuration: (min: number) => void;
  onUndo: () => void;
  onClose: () => void;
}

const MINUTES_KEY = "focus_minutes";

const setAlarm = (timer: FocusTimer | null, title = "") =>
  void invoke("set_focus_alarm", { endsAt: timer?.endsAt ?? null, warnAt: timer && warnAt(timer), title }).catch((e) =>
    console.warn("Aviso do foco indisponível", e),
  );

const setFocusing = (active: boolean) => void invoke("set_focusing", { active });

export function FocusMode({ item, next, onCapture, onSpent, onDone, onDuration, onUndo, onClose }: Props) {
  const [minutes, setMinutes] = useState(25);
  const [step, setStep] = useState("");
  const [timer, setTimer] = useState<FocusTimer | null>(null);
  const [doneSec, setDoneSec] = useState<number | null>(null);
  const [offer, setOffer] = useState(true);
  const [now, setNow] = useState(Date.now);
  const savedSec = useRef(0);
  const busy = useRef(false);
  const done = doneSec !== null;
  const ticking = timer !== null && !done;

  useEffect(() => {
    getSetting(MINUTES_KEY).then((v) => FOCUS_MINUTES.includes(Number(v)) && setMinutes(Number(v)));
  }, []);

  useEffect(() => {
    if (!ticking) return;
    setFocusing(true);
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => {
      setFocusing(false);
      clearInterval(tick);
    };
  }, [ticking]);

  useEffect(() => setAlarm(done ? null : timer, item.title), [timer, done, item.title]);
  useEffect(() => () => setAlarm(null), []);

  const start = () => {
    void setSetting(MINUTES_KEY, String(minutes));
    setNow(Date.now());
    setTimer(startTimer(Date.now(), minutes));
  };

  const change = (next: typeof toggleTimer) => {
    setNow(Date.now());
    setTimer((t) => t && next(t, Date.now()));
  };

  const saveSpent = async () => {
    const sec = timer ? Math.round(timeSpent(timer, Date.now()) / 1000) : 0;
    const extra = sec - savedSec.current;
    savedSec.current = sec;
    if (extra > 0) await onSpent(extra);
    return item.spentSec + sec;
  };

  /** Uma saída por vez: X repetido não conclui duas vezes. */
  const once = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    await fn();
    busy.current = false;
  };

  const finish = () =>
    once(async () => {
      const total = await saveSpent();
      if (!(await onDone())) return;
      if (total < 60) onClose();
      else setDoneSec(total);
    });

  const leave = () =>
    once(async () => {
      if (!done) await saveSpent();
      onClose();
    });

  const keys = useRef({ finish, leave });
  keys.current = { finish, leave };
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement;
    const guard = (fn: () => void) => (e: KeyboardEvent) => {
      if (typing(e)) return;
      e.preventDefault();
      fn();
    };
    return tinykeys(window, {
      Escape: () => void keys.current.leave(),
      "n n": guard(onCapture),
      ...(done ? { "$mod+z": guard(onUndo) } : { x: guard(() => void keys.current.finish()) }),
    });
  }, [done, onCapture, onUndo]);

  const left = timer ? timeLeft(timer, now) : 0;
  const running = timer?.endsAt != null;
  const better = done && offer && item.type !== "event" && item.type !== "goal" ? betterDuration(doneSec, durationOf(item)) : null;

  return (
    <div className="focus">
      <button className="ghost" onClick={leave}>
        <span className="k">Esc</span> {done ? "voltar" : "sair do foco"}
      </button>
      <main>
        {done ? (
          <>
            <span className="focus-done">
              <Icon name="check" />
            </span>
            <div className="focus-title">
              <h1>{item.title}</h1>
              <p role="status">Feito em {formatDuration(Math.round(doneSec / 60))}</p>
            </div>
            {better && (
              <div className="focus-offer">
                <p>
                  O Lapso contava com {formatDuration(durationOf(item))}. Contar com {formatDuration(better)} da próxima vez?
                </p>
                <div className="focus-actions">
                  <button
                    className="btn"
                    onClick={() => {
                      setOffer(false);
                      onDuration(better);
                    }}
                  >
                    Guardar {formatDuration(better)}
                  </button>
                  <button className="btn" onClick={() => setOffer(false)}>
                    Deixar assim
                  </button>
                </div>
              </div>
            )}
            <div className="focus-actions">
              <button className="btn primary" autoFocus onClick={leave}>
                Voltar
              </button>
            </div>
          </>
        ) : timer ? (
          <>
            <div className="focus-clock">
              <svg viewBox="0 0 260 260" aria-hidden>
                <circle cx="130" cy="130" r="122" />
                <circle cx="130" cy="130" r="122" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - left / timer.totalMs} />
              </svg>
              <span className="mono" role="timer" aria-label="Tempo restante">
                {clock(left)}
              </span>
              <span role="status">
                {left === 0 ? "acabou o tempo" : !running ? "pausado" : isEnding(timer, now) ? "dá pra ir fechando" : "em foco"}
              </span>
            </div>
            <div className="focus-title">
              <h1>{item.title}</h1>
              {step.trim() && <p>Primeiro: {step.trim()}</p>}
            </div>
            <div className="focus-actions">
              {left > 0 && (
                <button className="btn primary" autoFocus onClick={() => change(toggleTimer)}>
                  {running ? "Pausar" : "Continuar"}
                </button>
              )}
              <button className="btn" onClick={() => change(addTime)}>
                +5 min
              </button>
              <button className="btn" onClick={finish}>
                Concluir <span className="k">X</span>
              </button>
            </div>
          </>
        ) : (
          <form
            className="focus-start"
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
          >
            <h1>{item.title}</h1>
            <div className="choices" role="group" aria-label="Tempo de foco">
              {FOCUS_MINUTES.map((m) => (
                <button key={m} type="button" className="btn" aria-pressed={m === minutes} onClick={() => setMinutes(m)}>
                  {m} min
                </button>
              ))}
            </div>
            <div className="field">
              <label htmlFor="focus-step">Por onde você começa? (se quiser)</label>
              <input
                id="focus-step"
                value={step}
                maxLength={120}
                autoComplete="off"
                placeholder="Abrir o documento"
                onChange={(e) => setStep(e.target.value)}
              />
            </div>
            <button className="btn primary" autoFocus>
              Começar
            </button>
          </form>
        )}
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
