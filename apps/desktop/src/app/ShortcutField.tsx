import { useId, useState, type ReactNode } from "react";
import { toAccelerator } from "../lib/shortcut";

interface Props {
  label: string;
  value: string;
  error?: string | null;
  children?: ReactNode;
  onRecord: (accelerator: string) => void;
}

export function ShortcutField({ label, value, error, children, onRecord }: Props) {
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
    <div className="field">
      <label id={`${id}-label`} htmlFor={id}>
        {label}
      </label>
      <button
        id={id}
        type="button"
        aria-labelledby={`${id}-label ${id}`}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`recorder mono${recording ? " recording" : ""}`}
        onClick={() => setRecording(true)}
        onKeyDown={recording ? record : undefined}
        onBlur={() => setRecording(false)}
      >
        {recording ? "Aperte o novo atalho… (Esc cancela)" : value || "—"}
      </button>
      {error && (
        <span className="error" id={`${id}-error`} role="alert">
          {error}
        </span>
      )}
      {children}
    </div>
  );
}
