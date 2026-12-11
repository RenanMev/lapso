import { useEffect, useRef, useState } from "react";
import { TYPE_LABEL, formatDay, formatDuration, toISODate, type Item } from "@lapso/core";
import { lateText, type Focus, type View } from "../lib/views";
import { OtherDay } from "./OtherDay";

interface Props {
  item: Item;
  view: View;
  now: Date;
  today: string;
  /** O item de agora (ou o próximo do dia), com o tempo visível. */
  focus?: Focus;
  behind?: { onToday: () => void; onDay: (date: string) => void; onDrop: () => void };
  selected: boolean;
  editing: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onRename: (title: string) => void;
  onCancelEdit: () => void;
}

function minutesText(min: number): string {
  return min < 60 ? `${Math.max(1, min)} min` : formatDuration(min);
}

/** Pra onde o Enter leva um item do Inbox. */
function suggestion(item: Item, today: string): string {
  if (item.type === "note") return "Notas";
  return [item.date ? formatDay(item.date, today) : "hoje", item.time].filter(Boolean).join(" · ");
}

function hints(item: Item, view: View, today: string): Array<[string, string]> {
  if (view === "inbox") return [["↵", `aceitar: ${suggestion(item, today)}`], ["E", "editar"], ["⌫", "descartar"]];
  if (item.status === "done") return [["X", "reabrir"]];
  if (view === "upcoming") return [["X", "concluir"], ["E", "editar"], ["T", "trazer pra hoje"]];
  if (view === "notes") return [["X", "concluir"], ["E", "editar"]];
  return [["F", "focar"], ["X", "concluir"], ["D", "adiar"], ["E", "editar"]];
}

function focusText({ kind, start, end }: Focus, now: Date): string {
  if (kind === "current") return `até ${end.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  return `em ${minutesText(Math.ceil((start.getTime() - now.getTime()) / 60_000))}`;
}

export function ItemRow({ item, view, now, today, focus, behind, selected, editing, onSelect, onToggle, onRename, onCancelEdit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(item.title);

  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    if (editing) {
      setDraft(item.title);
      requestAnimationFrame(() => inputRef.current?.select());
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
    lateText(item, now),
    focus
      ? focusText(focus, now)
      : view !== "inbox" && item.time && item.durationMin && item.durationMin !== 60 && formatDuration(item.durationMin),
    view !== "inbox" && item.area && item.area[0]!.toUpperCase() + item.area.slice(1),
  ].filter(Boolean);

  const current = focus?.kind === "current";
  const progress = current
    ? Math.min(1, Math.max(0, (now.getTime() - focus.start.getTime()) / (focus.end.getTime() - focus.start.getTime())))
    : 0;

  return (
    <div
      ref={ref}
      className={`r t-${item.type}${selected ? " sel" : ""}${item.status === "done" ? " done" : ""}${current ? " now" : ""}${behind ? " behind" : ""}`}
      style={current ? ({ "--p": `${progress * 100}%` } as React.CSSProperties) : undefined}
      onMouseDown={onSelect}
      // Só movimento de verdade: a lista rolando sob o mouse parado não muda a seleção.
      onMouseMove={(e) => {
        if (!selected && !editing && (e.movementX || e.movementY)) onSelect();
      }}
      role="option"
      aria-selected={selected}
    >
      <span className="tm">{column}</span>
      <button
        className="mark"
        aria-label={item.status === "done" ? "Reabrir" : `Concluir ${TYPE_LABEL[item.type].toLowerCase()}`}
        title={TYPE_LABEL[item.type]}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        tabIndex={-1}
      >
        <span className={item.type === "event" ? "evbar" : item.type === "note" ? "dot" : "cb"} />
      </button>
      {editing ? (
        <input
          ref={inputRef}
          className="ti edit"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") onRename(draft);
            if (e.key === "Escape") onCancelEdit();
          }}
          onBlur={onCancelEdit}
          aria-label="Título"
        />
      ) : (
        <span className="ti">{item.title}</span>
      )}
      <span className="end">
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
        ) : (
          <span className="hint">
            {hints(item, view, today).map(([k, label]) => (
              <span key={k}>
                <span className="k">{k}</span>
                {label}
              </span>
            ))}
          </span>
        )}
      </span>
    </div>
  );
}
