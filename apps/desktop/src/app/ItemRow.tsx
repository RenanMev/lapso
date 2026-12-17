import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TYPE_LABEL, formatDay, formatDuration, goalProgress, goalText, hasDay, isCounted, isReached, noticeAt, toISODate, type Item } from "@lapso/core";
import { describe, editPatch } from "../lib/edit";
import { reason, type Suggestion } from "../lib/inbox";
import { focusText, lateText, type Focus, type View } from "../lib/views";
import { OtherDay } from "./OtherDay";

interface Props {
  item: Item;
  view: View;
  now: Date;
  today: string;
  /** O item de agora (ou o próximo do dia), com o tempo visível. */
  focus?: Focus;
  behind?: { onToday: () => void; onDay: (date: string) => void; onDrop: () => void };
  /** O item do Inbox que está sendo decidido. */
  decide?: { choices: Suggestion[]; onChoose: (choice: Suggestion) => void; onDay: (date: string) => void };
  /** O item atual, onde estão as setas. */
  selected: boolean;
  /** Está entre os marcados. */
  marked: boolean;
  /** Há dois ou mais marcados, e as ações valem para eles. */
  grouped: boolean;
  /** Está sendo arrastado. */
  dragged: boolean;
  editing: boolean;
  onSelect: (e: React.MouseEvent) => void;
  onToggle: () => void;
  /** `parse`: o texto passa pelo parser (Enter); sem ele, vira só o título (Ctrl+Enter). */
  onRename: (text: string, parse: boolean) => void;
  onEdit: () => void;
  onCancelEdit: () => void;
  onMenu: (at: { x: number; y: number }) => void;
}

function hints(item: Item, view: View): Array<[string, string]> {
  if (item.status === "done") return [["X", "reabrir"]];
  if (view === "upcoming") return [["X", "concluir"], ["E", "editar"], ["T", "trazer pra hoje"]];
  if (view === "notes") return [["↵", "abrir"], ["X", "concluir"], ["E", "editar"]];
  if (item.type === "goal") return [...(isCounted(item) ? [["+", "avançar"] as [string, string]] : []), ["X", "concluir"], ["E", "editar"]];
  return [["F", "focar"], ["X", "concluir"], ["D", "adiar"], ["E", "editar"]];
}

export function ItemRow({ item, view, now, today, focus, behind, decide, selected, marked, grouped, dragged, editing, onSelect, onToggle, onRename, onCancelEdit, onEdit, onMenu }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(item.title);

  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // Antes da próxima tecla: quem digita logo depois do E não perde letras.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (editing && input) {
      setDraft(item.title);
      input.value = item.title;
      input.focus();
      input.select();
    }
  }, [editing, item.title]);

  // Em Hoje, a coluna da hora é só do que tem hora hoje; a data de outro dia vai pro lado direito.
  const otherDay = view === "today" && item.date !== null && item.date !== today;
  const column =
    view === "notes"
      ? formatDay(toISODate(new Date(item.createdAt)), today).replace(/\/\d{4}$/, "")
      : view === "inbox" || otherDay
        ? ""
        : item.time;
  const info = [
    item.aiStatus === "pending" && "IA na fila",
    view === "inbox" && reason(item),
    lateText(item, now),
    item.moment,
    view !== "inbox" && item.status === "open" && item.time && item.leadMin && `aviso às ${noticeAt(item.time, item.leadMin)}`,
    focus
      ? focusText(focus, now)
      : view !== "inbox" && item.time && item.durationMin && item.durationMin !== 60 && formatDuration(item.durationMin),
    view !== "inbox" && item.area && item.area[0]!.toUpperCase() + item.area.slice(1),
  ].filter(Boolean);

  const goal = item.type === "goal" && item.status === "open" ? goalText(item, today) : "";
  /** Numa meta com contagem, a marca soma 1; nos demais itens, conclui. */
  const counts = item.status === "open" && isCounted(item);

  const current = focus?.kind === "current";
  const progress = current
    ? Math.min(1, Math.max(0, (now.getTime() - focus.start.getTime()) / (focus.end.getTime() - focus.start.getTime())))
    : 0;

  return (
    <div
      ref={ref}
      className={`r t-${item.type}${selected ? " sel" : ""}${marked ? " marked" : ""}${dragged ? " dragged" : ""}${item.status === "done" ? " done" : ""}${current ? " now" : ""}${behind ? " behind" : ""}${decide ? " deciding" : ""}`}
      style={current ? ({ "--p": `${progress * 100}%` } as React.CSSProperties) : undefined}
      // Só o clique seleciona: o mouse de passagem só destaca, e os atalhos continuam no item escolhido.
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        if (e.shiftKey) e.preventDefault(); // senão o navegador seleciona o texto entre os cliques
        onSelect(e);
      }}
      onContextMenu={(e) => {
        if (editing) return;
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      role="option"
      aria-selected={grouped ? marked : selected}
    >
      <span className="tm">{column}</span>
      <button
        className="mark"
        aria-label={item.status === "done" ? "Reabrir" : counts ? "Avançar meta" : `Concluir ${TYPE_LABEL[item.type].toLowerCase()}`}
        title={TYPE_LABEL[item.type]}
        onClick={(e) => {
          e.stopPropagation();
          if (!e.shiftKey && !e.ctrlKey && !e.metaKey) onToggle();
        }}
        tabIndex={-1}
      >
        <span
          className={
            item.type === "event" ? "evbar" : item.type === "note" ? "dot" : item.type === "goal" && item.status === "open" ? `cb goal${isReached(item, today) ? " full" : ""}` : "cb"
          }
          style={counts ? ({ "--done": `${(goalProgress(item, today) / item.target!) * 100}%` } as React.CSSProperties) : undefined}
        />
      </button>
      {editing ? (
        <span className="edit-wrap">
          <input
            ref={inputRef}
            className="ti edit"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") onRename(draft, !(e.ctrlKey || e.metaKey));
              if (e.key === "Escape") onCancelEdit();
            }}
            onBlur={onCancelEdit}
            aria-label="Título"
            aria-describedby={`${item.id}-understood`}
          />
          <span className="understood" id={`${item.id}-understood`}>
            <span>{draft.trim() && draft.trim() !== item.title ? describe({ ...item, ...editPatch(item, draft, now) }, today) : ""}</span>
            <span className="k">↵ salvar · Ctrl ↵ só o título</span>
          </span>
        </span>
      ) : (
        <span className="ti" onDoubleClick={onEdit}>
          {item.title}
          {view === "notes" && item.body?.trim() && <span className="body">{item.body.trim().split("\n")[0]}</span>}
        </span>
      )}
      <span className="end">
        {goal && <span className="count">{goal}</span>}
        <span className="meta">
          {view === "inbox" && item.raw.trim() !== item.title.trim() && <span className="raw">“{item.raw}”</span>}
          {info.map((t) => (
            <span key={String(t)}>{t}</span>
          ))}
        </span>
        {behind ? (
          <span className="hint acts">
            <button className="btn" onClick={behind.onToday}>
              Fazer hoje
            </button>
            <OtherDay today={today} onPick={behind.onDay} />
            <button className="btn" onClick={behind.onDrop}>
              Deixar pra lá
            </button>
          </span>
        ) : view === "inbox" || grouped ? null : (
          <span className="hint">
            {hints(item, view).map(([k, label]) => (
              <span key={k}>
                <span className="k">{k}</span>
                {label}
              </span>
            ))}
          </span>
        )}
      </span>
      {decide && (
        <div className="decide">
          {decide.choices.map((choice, n) => (
            <button key={choice.label} className={n ? "btn" : "btn primary"} onClick={() => decide.onChoose(choice)}>
              {choice.label} <span className="k">{n + 1}</span>
            </button>
          ))}
          {hasDay(item) && <OtherDay today={today} onPick={decide.onDay} />}
          <span className="keys">
            <span className="k">↵</span> aceitar
            <span className="k">E</span> editar
            <span className="k">⌫</span> descartar
          </span>
        </div>
      )}
    </div>
  );
}
