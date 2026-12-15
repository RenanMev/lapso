import { LEADS, type NoticeSettings as Notices } from "../lib/notices";
import { Icon } from "./Icon";
import { Row, Segmented, SwitchRow } from "./Row";

/** O mesmo texto que o Rust mostra num evento às 15:00 (`notices.rs`). */
function Preview({ on, lead, title }: Notices) {
  return (
    <div className={`stage${on ? "" : " off"}`} role="status" aria-label="Prévia do aviso">
      <div className="notice">
        <span className="app-icon">
          <Icon name="ai" />
        </span>
        <div>
          <b>{!on ? "Avisos desligados" : title ? "Reunião com a Ana" : "Um compromisso chegando"}</b>
          <span>{on ? `Em ${lead} min, às 15:00` : "O Lapso não vai chamar você"}</span>
        </div>
        {on && <time>14:{60 - lead}</time>}
      </div>
    </div>
  );
}

export function NoticeSettings({ value, onChange }: { value: Notices; onChange: (next: Notices) => void }) {
  const set = (patch: Partial<Notices>) => onChange({ ...value, ...patch });
  return (
    <>
      <Preview {...value} />
      <SwitchRow id="notices-on" label="Avisar na hora de cada item" checked={value.on} onChange={(on) => set({ on })} />
      {value.on && (
        <>
          <Row label="Antes de cada evento" help="Lembretes e tarefas avisam na hora marcada.">
            <Segmented
              name="notices-lead"
              label="Antes de cada evento"
              value={value.lead}
              options={LEADS.map((lead) => ({ value: lead, label: `${lead} min` }))}
              onChange={(lead) => set({ lead })}
            />
          </Row>
          <SwitchRow
            id="notices-title"
            label="Mostrar o título no aviso"
            help="Desligue se outras pessoas veem a sua tela."
            checked={value.title}
            onChange={(title) => set({ title })}
          />
          <SwitchRow
            id="notices-wait"
            label="Esperar o foco acabar"
            help="Em foco, lembretes e tarefas ficam para o fim."
            checked={value.wait}
            onChange={(wait) => set({ wait })}
          />
        </>
      )}
    </>
  );
}
