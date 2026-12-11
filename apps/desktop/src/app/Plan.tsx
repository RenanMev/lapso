import { useEffect, useState } from "react";
import { formatDuration, type Item } from "@lapso/core";
import { loadDoneTasks } from "../lib/db";
import { agenda, minutesOf, planDay, plannable, suggest, usualDurations, usualOf, type DayPlan, type Usual } from "../lib/plan";
import { lateText } from "../lib/views";
import { Icon } from "./Icon";

interface Props {
  items: Item[];
  now: Date;
  onStart: (plan: DayPlan) => void;
  onClose: () => void;
}

const origin = (item: Item, now: Date, usual: ReadonlyMap<string, Usual>) =>
  [
    lateText(item, now),
    usualOf(item, usual)?.measured && "costuma levar",
    item.area && item.area[0]!.toUpperCase() + item.area.slice(1),
  ]
    .filter(Boolean)
    .join(" · ");

function verdict({ unfit, usedMin, freeMin }: DayPlan): string {
  if (unfit.length) return unfit.length === 1 ? "1 item não cabe hoje" : `${unfit.length} itens não cabem hoje`;
  if (!freeMin) return "Sem horário livre hoje";
  return usedMin > freeMin * 0.75 ? "Cabe, mas fica justo" : "Cabe com folga";
}

export function Plan({ items, now, onStart, onClose }: Props) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [usual, setUsual] = useState<ReadonlyMap<string, Usual> | null>(null);

  // Só ao abrir: depois disso, quem marca é a pessoa.
  useEffect(() => {
    loadDoneTasks()
      .catch(() => [])
      .then((done) => {
        const usual = usualDurations(done);
        setUsual(usual);
        setChosen(new Set(suggest(items, now, usual).map((i) => i.id)));
      });
  }, []);

  if (!usual) return null;

  const tasks = plannable(items, now);
  const plan = planDay(items, tasks.filter((t) => chosen.has(t.id)), now, usual);
  const day = [
    ...agenda(items, now).map((item) => ({ item, time: item.time!, added: false })),
    ...plan.placed.map((p) => ({ ...p, added: true })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <header className="mh">
        <h1>Planejar o dia</h1>
        <span className="sub">leva uns 2 minutos</span>
        <button className="ghost" onClick={onClose}>
          Pular hoje <span className="k">Esc</span>
        </button>
      </header>
      <div className="plan">
        <section>
          <h2>O que entra hoje?</h2>
          <p>O Lapso já marca até três que cabem. Troque como quiser.</p>
          {tasks.map((t, index) => (
            <button
              key={t.id}
              className="plan-task"
              aria-pressed={chosen.has(t.id)}
              autoFocus={index === 0}
              onClick={() => toggle(t.id)}
            >
              <span className="plan-check">
                <Icon name="check" />
              </span>
              <span className="ti">
                {t.title}
                <small>{plan.unfit.includes(t) ? <span className="late">Não cabe hoje</span> : origin(t, now, usual)}</small>
              </span>
              <span className="mono">{formatDuration(minutesOf(t, usual))}</span>
            </button>
          ))}
          {tasks.length === 0 && <div className="empty">Nenhuma tarefa de hoje está sem horário.</div>}
        </section>
        <section>
          <h2>Como fica</h2>
          <p>Nos horários livres, das 8h às 20h, com um respiro depois de cada evento.</p>
          <div className={`plan-fit${plan.unfit.length ? " over" : ""}`}>
            <span role="status">{verdict(plan)}</span>
            <span className="mono">
              {formatDuration(plan.usedMin)} de {formatDuration(plan.freeMin)}
            </span>
            <div className="plan-bar">
              <i style={{ width: `${(plan.usedMin / (plan.freeMin || 1)) * 100}%` }} />
            </div>
          </div>
          {day.map(({ item, time, added }) => (
            <div key={item.id} className={`plan-row t-${item.type}${added ? " added" : ""}`}>
              <span className="mono">{time}</span>
              <span className="dot" />
              <span className="ti">{item.title}</span>
            </div>
          ))}
          <button className="btn primary" onClick={() => onStart(plan)}>
            Começar o dia
          </button>
        </section>
      </div>
    </>
  );
}
