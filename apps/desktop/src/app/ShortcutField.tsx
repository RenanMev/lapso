import { useId, useState } from "react";
import { toAccelerator } from "../lib/shortcut";
import { Row, RowError } from "./Row";

interface Props {
  label: string;
  value: string;
  help: string;
  error?: string | null;
  onRecord: (accelerator: string) => void;
}

export function ShortcutField({ label, value, help, error, onRecord }: Props) {
  const id = useId();
  const [recording, setRecording] = useState(false);

  const record = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return setRecording(false);
    const accel = toAccelerator(e);
    if (!accel) return;
    setRecording(false);
    onRecord(accel);
  };

  return (
    <Row
      label={label}
      htmlFor={id}
      labelId={`${id}-label`}
      help={help}
      helpId={`${id}-help`}
      below={error && <RowError id={`${id}-error`}>{error}</RowError>}
    >
      <button
        id={id}
        type="button"
        aria-labelledby={`${id}-label ${id}`}
        aria-describedby={error ? `${id}-error` : `${id}-help`}
        className={`recorder mono${recording ? " recording" : ""}`}
        onClick={() => setRecording(true)}
        onKeyDown={recording ? record : undefined}
        onBlur={() => setRecording(false)}
      >
        {recording ? "Aperte o novo atalho… (Esc cancela)" : value || "—"}
      </button>
    </Row>
  );
}
