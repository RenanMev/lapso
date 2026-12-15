import { useCallback, useEffect, useRef, useState } from "react";
import { TYPE_LABEL, toHHMM, toISODate, type Item } from "@lapso/core";
import { dayAndMonth } from "../lib/search";

const SAVE_MS = 400;

interface Props {
  note: Item;
  field: React.RefObject<HTMLTextAreaElement | null>;
  /** `before`: o texto de antes, na primeira gravação desde que a pessoa entrou no campo. Devolve se gravou. */
  onSave: (body: string, before?: string | null) => Promise<boolean>;
  onClose: () => void;
}

/** A nota aberta ao lado da lista. O texto se salva sozinho. */
export function NotePanel({ note, field, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(note.body ?? "");
  const timer = useRef<number>(undefined);
  /** O que falta gravar, o último texto gravado e se esta edição já entrou no histórico. */
  const work = useRef({ pending: null as string | null, saved: note.body, recorded: false });

  // Mudou por fora, como num Ctrl+Z na lista. Com o campo em foco, vale o que está sendo escrito.
  useEffect(() => {
    if (document.activeElement === field.current || work.current.pending !== null) return;
    work.current.saved = note.body;
    setDraft(note.body ?? "");
  }, [note.body, field]);

  const save = useRef(onSave);
  save.current = onSave;
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const w = work.current;
    if (w.pending === null) return;
    const text = w.pending;
    const { saved, recorded } = w;
    Object.assign(w, { pending: null, saved: text || null, recorded: true });
    void save.current(text, recorded ? undefined : saved).then((ok) => {
      // Não gravou: continua faltando, e a próxima tecla ou a saída do campo tenta de novo.
      if (!ok) Object.assign(w, { pending: w.pending ?? text, saved, recorded });
    });
  }, []);
  useEffect(() => flush, [flush]);

  const write = (text: string) => {
    setDraft(text);
    work.current.pending = text;
    window.clearTimeout(timer.current);
    // A primeira tecla grava na hora: daí em diante, a IA não troca mais esta nota.
    if (!work.current.recorded) flush();
    else timer.current = window.setTimeout(flush, SAVE_MS);
  };

  const created = new Date(note.createdAt);
  const meta = [
    TYPE_LABEL[note.type],
    `capturada em ${dayAndMonth(toISODate(created))}, ${toHHMM(created)}`,
    note.area && note.area[0]!.toUpperCase() + note.area.slice(1),
  ].filter(Boolean);

  return (
    <aside className="note" aria-label={note.title}>
      <h2>{note.title}</h2>
      <p>{meta.join(" · ")}</p>
      <textarea
        ref={field}
        value={draft}
        aria-label="Texto da nota"
        placeholder="Escreva o que quiser guardar aqui…"
        onFocus={() => (work.current.recorded = false)}
        onChange={(e) => write(e.target.value)}
        onBlur={flush}
        onKeyDown={(e) => {
          // As letras são do texto; só a busca e a captura continuam valendo.
          if ((e.ctrlKey || e.metaKey) && "kfn".includes(e.key.toLowerCase())) return;
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      />
      <footer>
        <span>
          <span className="k">↵</span> escrever
        </span>
        <span>
          <span className="k">Esc</span> voltar à lista
        </span>
        <span>Salva sozinho enquanto você escreve</span>
      </footer>
    </aside>
  );
}
