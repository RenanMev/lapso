import { useEffect, useRef, useState } from "react";
import { OPTIONAL_TOOLS } from "../lib/agent";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { processQueue } from "../lib/ai";
import { DEFAULT_VOICE_SHORTCUT, getVoiceSettings, syncVoiceShortcut } from "../lib/audio";
import { getSetting, setSetting } from "../lib/db";
import { DEFAULT_NOTICES, LEADS, getNoticeSettings, saveNoticeSettings } from "../lib/notices";
import { conflictsWithTyping } from "../lib/shortcut";
import { AUDIO_AI, AiSettings, TEXT_AI, type AiSettingsHandle } from "./AiSettings";
import { AiUses, AutoAi } from "./AutoAi";
import { DataSettings } from "./DataSettings";
import { Icon } from "./Icon";
import { Picker } from "./Picker";
import { ShortcutField } from "./ShortcutField";
import { useDialogFocus } from "./useDialogFocus";

export interface ShortcutStatus {
  accelerator: string;
  registered: boolean;
  error: string | null;
  wayland: boolean;
}

export function Settings({ status, onClose }: { status: ShortcutStatus | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef);

  const ai = useRef<AiSettingsHandle>(null);
  const audio = useRef<AiSettingsHandle>(null);
  const [auto, setAuto] = useState<boolean | null>(null);
  const [chat, setChat] = useState(false);
  const [toolsOff, setToolsOff] = useState<string[]>([]);
  const [autostart, setAutostart] = useState(false);
  const [shortcut, setShortcut] = useState(status?.accelerator ?? "");
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [notices, setNotices] = useState(DEFAULT_NOTICES);
  const [mic, setMic] = useState("");
  const [mics, setMics] = useState<Array<{ id: string; name: string }>>([]);
  const [voiceShortcut, setVoiceShortcut] = useState(DEFAULT_VOICE_SHORTCUT);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  useEffect(() => {
    getSetting("ai_auto").then((v) => setAuto(v === "1"));
    getSetting("ai_chat").then((v) => setChat(v === "1"));
    getSetting("ai_tools_off").then((v) => setToolsOff(v ? v.split(",") : []));
    isEnabled().then(setAutostart).catch(() => setAutostart(false));
    getNoticeSettings().then(setNotices);
    getVoiceSettings().then((v) => {
      setMic(v.mic);
      setVoiceShortcut(v.shortcut);
    });
    invoke<typeof mics>("list_microphones").then(setMics, () => {});
  }, []);

  const changeShortcut = async (accel: string) => {
    try {
      const s = await invoke<ShortcutStatus>("set_shortcut", { accelerator: accel });
      setShortcut(s.accelerator);
      setShortcutError(null);
    } catch (err) {
      setShortcutError(`Não deu pra usar ${accel}: ${String(err)}`);
    }
  };

  const changeVoiceShortcut = (accel: string) => {
    if (accel === shortcut || conflictsWithTyping(accel)) return setVoiceError(`${accel} já tem outro uso.`);
    setVoiceShortcut(accel);
    setVoiceError(null);
  };

  const save = async () => {
    if (!(await ai.current?.save()) || !(await audio.current?.save())) return;
    await setSetting("ai_auto", auto ? "1" : "0");
    await setSetting("ai_chat", chat ? "1" : "0");
    await setSetting("ai_tools_off", toolsOff.join(","));
    await saveNoticeSettings(notices);
    await setSetting("audio_mic", mic);
    try {
      await syncVoiceShortcut(voiceShortcut);
    } catch (err) {
      return setVoiceError(`Não deu pra usar ${voiceShortcut}: ${String(err)}`);
    }
    await setSetting("audio_shortcut", voiceShortcut);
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
        aria-label="Ajustes"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          e.stopPropagation();
        }}
      >
        <h2>Ajustes</h2>

        <ShortcutField label="Atalho de captura" value={shortcut} error={shortcutError} onRecord={changeShortcut}>
          {status?.wayland && (
            <span className="help">
              No Wayland, se o atalho não disparar, crie um atalho do sistema que rode <code>lapso --capture</code>, ou <code>lapso --voice</code> para falar.
            </span>
          )}
        </ShortcutField>

        {auto === false && <AiSettings ref={ai} kind={TEXT_AI} />}
        {auto && <AutoAi ref={ai} />}
        <label className="check-field">
          <input type="checkbox" checked={!!auto} onChange={(e) => setAuto(e.target.checked)} />
          Escolher o modelo por mim
        </label>
        <div className="field">
          <label className="check-field">
            <input type="checkbox" checked={chat} onChange={(e) => setChat(e.target.checked)} aria-describedby="chat-help" />
            Conversar e mudar meus itens
          </label>
          <span className="help" id="chat-help">
            Para pedidos como “joga o resto pra amanhã”. A IA passa a receber os títulos e horários dos seus itens.
          </span>
          {chat &&
            OPTIONAL_TOOLS.map((t) => (
              <label key={t.id} className="check-field sub">
                <input
                  type="checkbox"
                  checked={!toolsOff.includes(t.id)}
                  onChange={(e) => setToolsOff(e.target.checked ? toolsOff.filter((x) => x !== t.id) : [...toolsOff, t.id])}
                />
                {t.label}
              </label>
            ))}
        </div>
        <AiUses />
        <hr />
        <AiSettings ref={audio} kind={AUDIO_AI}>
          <div className="field">
            <label id="mic-label" htmlFor="mic">
              Microfone
            </label>
            <Picker
              id="mic"
              labelId="mic-label"
              value={mic}
              groups={[
                { options: [{ value: "", label: "Padrão do sistema" }] },
                { options: mics.map((m) => ({ value: m.id, label: m.name })) },
                { options: mic && !mics.some((m) => m.id === mic) ? [{ value: mic, label: "Desconectado agora" }] : [] },
              ]}
              icon={() => <Icon name="mic" />}
              placeholder="Microfone"
              empty="Nenhum microfone com esse nome"
              onChange={setMic}
            />
          </div>
          <ShortcutField label="Atalho para falar" value={voiceShortcut} error={voiceError} onRecord={changeVoiceShortcut}>
            <span className="help">Abre a barra já ouvindo, de qualquer app. Aperte de novo para terminar.</span>
          </ShortcutField>
        </AiSettings>
        <hr />

        <label className="check-field">
          <input type="checkbox" checked={notices.on} onChange={(e) => setNotices({ ...notices, on: e.target.checked })} />
          Avisar na hora de cada item
        </label>
        {notices.on && (
          <>
            <div className="field" role="group" aria-label="Avisar eventos quanto tempo antes">
              <label>Antes de cada evento</label>
              <div className="choices">
                {LEADS.map((lead) => (
                  <button key={lead} className="btn" aria-pressed={notices.lead === lead} onClick={() => setNotices({ ...notices, lead })}>
                    {lead} min
                  </button>
                ))}
              </div>
            </div>
            <label className="check-field">
              <input type="checkbox" checked={notices.wait} onChange={(e) => setNotices({ ...notices, wait: e.target.checked })} />
              Em foco, deixar lembretes e tarefas para o fim
            </label>
            <label className="check-field">
              <input type="checkbox" checked={notices.title} onChange={(e) => setNotices({ ...notices, title: e.target.checked })} />
              Mostrar o título no aviso
            </label>
          </>
        )}
        <hr />

        <label className="check-field">
          <input type="checkbox" checked={autostart} onChange={(e) => setAutostart(e.target.checked)} />
          Abrir junto com o sistema
        </label>
        <hr />

        <DataSettings />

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
