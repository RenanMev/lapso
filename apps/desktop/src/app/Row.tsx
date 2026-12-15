import type { ReactNode } from "react";

interface Props {
  label: ReactNode;
  /** O campo que o rótulo nomeia. Sem ele, o rótulo só dá nome por `labelId`. */
  htmlFor?: string;
  labelId?: string;
  help?: ReactNode;
  helpId?: string;
  /** Campo largo: ocupa metade da linha. */
  wide?: boolean;
  /** Detalhe da opção de cima. */
  sub?: boolean;
  /** Ocupa a linha inteira, embaixo: erros e respostas. */
  below?: ReactNode;
  children?: ReactNode;
}

/** Uma opção dos Ajustes: nome e explicação à esquerda, controle à direita. */
export function Row({ label, htmlFor, labelId, help, helpId, wide, sub, below, children }: Props) {
  return (
    <div className={`row${wide ? " wide" : ""}${sub ? " sub" : ""}`}>
      <div>
        {htmlFor ? (
          <label className="name" id={labelId} htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <div className="name" id={labelId}>
            {label}
          </div>
        )}
        {help && (
          <p className="help" id={helpId}>
            {help}
          </p>
        )}
      </div>
      <div className="ctl">{children}</div>
      {below}
    </div>
  );
}

interface SwitchProps {
  id: string;
  label: string;
  help?: string;
  sub?: boolean;
  checked: boolean;
  error?: string;
  onChange: (checked: boolean) => void;
}

export function SwitchRow({ id, label, help, sub, checked, error, onChange }: SwitchProps) {
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <Row label={label} htmlFor={id} help={help} helpId={`${id}-help`} sub={sub} below={error && <RowError id={`${id}-error`}>{error}</RowError>}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        aria-describedby={described || undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
    </Row>
  );
}

export const RowError = ({ id, children }: { id: string; children: ReactNode }) => (
  <p className="error" id={id} role="alert">
    {children}
  </p>
);

interface SegmentedProps<T extends string | number> {
  name: string;
  label: string;
  value: T | null;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}

export function Segmented<T extends string | number>({ name, label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}
