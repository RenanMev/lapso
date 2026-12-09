import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { validateApiUrl } from "@lapso/core";
import { getSetting, setSetting } from "../lib/db";
import { processQueue } from "../lib/ai";
import { useDialogFocus } from "./useDialogFocus";

export interface ShortcutStatus {
  accelerator: string;
  registered: boolean;
  error: string | null;
  wayland: boolean;
}

const KEY_NAMES: Record<string, string> = { Space: "Space", Enter: "Enter", Backquote: "`", Slash: "/", Period: ".", Comma: "," };

/** Converte um keydown em acelerador do Tauri, ex.: "Ctrl+Alt+N". */
function toAccelerator(e: React.KeyboardEvent): string | null {
  const code = e.nativeEvent.code;
  let key: string | undefined;
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else key = KEY_NAMES[code];
  if (!key) return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  if (mods.length === 0) return null; // atalho global sem modificador atrapalharia a digitação
  return [...mods, key].join("+");
}

export function Settings({ status, onClose }: { status: ShortcutStatus | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef);

  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [autostart, setAutostart] = useState(false);
  const [recording, setRecording] = useState(false);
  const [shortcut, setShortcut] = useState(status?.accelerator ?? "");
  const [shortcutError, setShortcutError] = useState<string | null>(null);

  useEffect(() => {
    getSetting("api_url").then((v) => setUrl(v ?? ""));
    getSetting("api_token").then((v) => setToken(v ?? ""));
    isEnabled().then(setAutostart).catch(() => setAutostart(false));
  }, []);

  const record = async (e: React.KeyboardEvent) => {
    if (e.key === "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return setRecording(false);
    const accel = toAccelerator(e);
    if (!accel) return;
    setRecording(false);
    try {
      const s = await invoke<ShortcutStatus>("set_shortcut", { accelerator: accel });
      setShortcut(s.accelerator);
      setShortcutError(null);
    } catch (err) {
      setShortcutError(`Não deu pra usar ${accel}: ${String(err)}`);
    }
  };

  const save = async () => {
    const result = validateApiUrl(url);
    if (!result.ok) {
      setUrlError(result.error);
      return;
    }
    await setSetting("api_url", result.value);
    await setSetting("api_token", token.trim());
    try {
      if (autostart) await enable();
      else await disable();
    } catch {
      // Em desenvolvimento o autostart pode falhar; não impede salvar o resto.
    }
    onClose();
    processQueue();
  };

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="dialog"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Configurações"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !recording) onClose();
          e.stopPropagation();
        }}
      >
        <h2>Configurações</h2>

        <div className="field">
          <label>Atalho de captura</label>
          <button className={`recorder mono${recording ? " recording" : ""}`} onClick={() => setRecording(true)} onKeyDown={recording ? record : undefined} onBlur={() => setRecording(false)}>
            {recording ? "Aperte o novo atalho… (Esc cancela)" : shortcut || "—"}
          </button>
          {shortcutError && <span className="error">{shortcutError}</span>}
          {status?.wayland && (
            <span className="help">
              No Wayland, se o atalho não disparar, crie um atalho do sistema que rode <code>lapso --capture</code>.
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor="api-url">Servidor do Lapso (IA)</label>
          <input
            id="api-url"
            type="url"
            placeholder="http://127.0.0.1:8787"
            value={url}
            aria-invalid={!!urlError}
            aria-describedby={urlError ? "api-url-error" : undefined}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlError(null);
            }}
          />
          {urlError && <span className="error" id="api-url-error" role="alert">{urlError}</span>}
          <span className="help">Vazio: só o parser local, sem IA. O texto só sai do computador para este servidor.</span>
        </div>

        <div className="field">
          <label htmlFor="api-token">Token do servidor</label>
          <input id="api-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
        </div>

        <label className="check-field">
          <input type="checkbox" checked={autostart} onChange={(e) => setAutostart(e.target.checked)} />
          Abrir junto com o sistema
        </label>

        <div className="dialog-actions">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}
