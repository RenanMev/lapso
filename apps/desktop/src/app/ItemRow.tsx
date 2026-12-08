import { useEffect, useRef, useState } from "react";
import { TYPE_LABEL, formatDay, formatDuration, type Item } from "@lapso/core";
import { isOverdue, type View } from "../lib/views";

interface Props {
  item: Item;
  view: View;
  now: Date;
  today: string;
  selected: boolean;
  editing: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onRename: (title: string) => void;
  onCancelEdit: () => void;
}

const Hint = ({ k, label }: { k: string; label: string }) => (
  <span>
    <kbd>{k}</kbd>
    {label}
  </span>
);

function Hints({ view }: { view: View }) {
  if (view === "inbox")
    return (
      <span className="hints">
        <Hint k="↵" label="aceitar" />
        <Hint k="E" label="editar" />
        <Hint k="T" label="hoje" />
        <Hint k="⌫" label="descartar" />
      </span>
    );
  return (
    <span className="hints">
      <Hint k="X" label="concluir" />
      <Hint k="D" label="amanhã" />
      <Hint k="T" label="hoje" />
      <Hint k="E" label="editar" />
    </span>
  );
}

export function ItemRow({ item, view, now, today, selected, editing, onSelect, onToggle, onRename, onCancelEdit }: Props) {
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

  const late = isOverdue(item, now);
  const showDate = item.date && (view !== "today" || item.date !== today);

  return (
    <div
      ref={ref}
      className={`row t-${item.type}${selected ? " selected" : ""}${item.status === "done" ? " done" : ""}`}
      onMouseDown={onSelect}
      role="option"
      aria-selected={selected}
    >
      <button
        className="check-btn"
        aria-label={item.status === "done" ? "Reabrir" : `Concluir ${TYPE_LABEL[item.type].toLowerCase()}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        tabIndex={-1}
      />
      {editing ? (
        <input
          ref={inputRef}
          className="title-input"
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
        <span className="title">{item.title}</span>
      )}
      <span className="meta">
        <span className="meta meta-info">
          {item.aiStatus === "pending" && <span className="chip ai-pending" title="Aguardando a IA">IA</span>}
          {late && <span className="chip late">atrasado</span>}
          {item.area && <span className="chip">{item.area}</span>}
          {showDate && <span className="mono">{formatDay(item.date!, today)}</span>}
          {item.time && <span className="mono">{item.time}</span>}
          {item.time && item.durationMin && <span className="mono">{formatDuration(item.durationMin)}</span>}
        </span>
        <Hints view={view} />
      </span>
      {view === "inbox" && item.raw.trim() !== item.title.trim() && <span className="raw">“{item.raw}”</span>}
    </div>
  );
}
