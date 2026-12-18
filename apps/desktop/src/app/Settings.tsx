import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { OPTIONAL_TOOLS } from "../lib/agent";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { getAiMode, keyChanged, processQueue, setAiMode, type AiMode } from "../lib/ai";
import { DEFAULT_VOICE_SHORTCUT, getVoiceSettings, syncVoiceShortcut } from "../lib/audio";
import { getSetting, setSetting } from "../lib/db";
import { DEFAULT_NOTICES, getNoticeSettings, saveNoticeSettings, type NoticeSettings as Notices } from "../lib/notices";
import { inOrder } from "../lib/saving";
import { conflictsWithTyping } from "../lib/shortcut";
import { AUDIO_AI, AiSettings, TEXT_AI, type AiSectionProps, type Route } from "./AiSettings";
import { AiUses, AutoAi } from "./AutoAi";
import { DataSettings } from "./DataSettings";
import { Icon, type IconName } from "./Icon";
import { NoticeSettings } from "./NoticeSettings";
import { Picker } from "./Picker";
import { Row, Segmented, SwitchRow } from "./Row";
import { ShortcutField } from "./ShortcutField";
import { useDialogFocus } from "./useDialogFocus";

export interface ShortcutStatus {
  accelerator: string;
  registered: boolean;
  error: string | null;
  wayland: boolean;
}

const SAVED_MS = 1800;

const TABS = [
  { id: "general", label: "Geral", icon: "cog", lead: "Como o Lapso abre e como você chama a barra de captura." },
  { id: "ai", label: "Inteligência artificial", icon: "ai", lead: "Ajuda a entender frases mais complicadas. O Lapso também funciona sem ela." },
  { id: "voice", label: "Voz", icon: "mic", lead: "Fale em vez de digitar. O texto aparece para você conferir antes de salvar." },
  { id: "notices", label: "Avisos", icon: "bell", lead: "O Lapso chama você na hora de cada item." },
  { id: "data", label: "Seus dados", icon: "data", lead: "Seus itens ficam neste computador. Não há conta nem sincronização." },
] as const satisfies ReadonlyArray<{ id: string; label: string; icon: IconName; lead: string }>;
type Tab = (typeof TABS)[number]["id"];

const MODES: ReadonlyArray<{ value: AiMode; label: string }> = [
  { value: "off", label: "Desligada" },
  { value: "auto", label: "Escolher por mim" },
  { value: "one", label: "Usar só uma" },
];

const AI_OFF: Route = { state: "Desligada", out: false, text: "O Lapso entende as frases sozinho, e nada sai do computador." };

const RouteLine = ({ route }: { route: Route | null }) => (
  <div className={`route${route?.out ? " out" : ""}`} role="status">
    {route && (
      <>
        <Icon name={route.out ? "next" : "lock"} />
        <span>{route.text}</span>
      </>
    )}
  </div>
);

export function Settings({ status, onClose }: { status: ShortcutStatus | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  useDialogFocus(dialogRef);

  const [tab, setTab] = useState<Tab>("general");
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const messageTimer = useRef<number>(undefined);

  const [mode, setMode] = useState<AiMode | null>(null);
  const [textRoute, setTextRoute] = useState<Route | null>(null);
  const [voiceRoute, setVoiceRoute] = useState<Route | null>(null);
  const [keyVersion, setKeyVersion] = useState(0);
  const [chat, setChat] = useState(false);
  const [toolsOff, setToolsOff] = useState<string[]>([]);
  const [autostart, setAutostart] = useState(false);
  const [autostartError, setAutostartError] = useState("");
  /** `null` onde a nota não existe (fora do Windows). */
  const [nota, setNota] = useState<boolean | null>(null);
  const [shortcut, setShortcut] = useState(status?.accelerator ?? "");
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [notices, setNotices] = useState<Notices | null>(null);
  const [mic, setMic] = useState("");
  const [mics, setMics] = useState<Array<{ id: string; name: string }>>([]);
  const [voiceShortcut, setVoiceShortcut] = useState(DEFAULT_VOICE_SHORTCUT);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  useLayoutEffect(() => tabRefs.current.general?.focus(), []);

  useEffect(() => {
    // Quem reabre logo depois de mudar algo espera a mudança anterior ser salva.
    void inOrder(async () => {
      setMode(await getAiMode());
      setChat((await getSetting("ai_chat")) === "1");
      setToolsOff((await getSetting("ai_tools_off"))?.split(",").filter(Boolean) ?? []);
      setNotices(await getNoticeSettings());
      const voice = await getVoiceSettings();
      setMic(voice.mic);
      setVoiceShortcut(voice.shortcut);
    });
    isEnabled().then(setAutostart).catch(() => setAutostart(false));
    invoke<typeof mics>("list_microphones").then(setMics, () => {});
    invoke<boolean>("nota_shown").then(setNota, () => {});
    // Também muda pela bandeja, com os Ajustes abertos.
    const unNota = listen<boolean>("nota-shown", ({ payload }) => setNota(payload));
    return () => {
      window.clearTimeout(messageTimer.current);
      unNota.then((f) => f());
    };
  }, []);

  useLayoutEffect(() => {
    mainRef.current!.scrollTop = 0;
  }, [tab]);

  const say = (text: string, failed = false) => {
    setMessage({ text, failed });
    window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setMessage(null), failed ? SAVED_MS * 3 : SAVED_MS);
  };

  const save: AiSectionProps["onSave"] = (work, text = "Salvo") =>
    inOrder(work).then(
      () => {
        if (text) say(text);
      },
      (e) => {
        console.warn("Falha ao salvar os ajustes", e);
        say("Não deu pra salvar. Tente de novo.", true);
      },
    );

  /** O atalho de voz só fica ligado enquanto há um serviço pronto para ouvir. */
  const syncVoice = () =>
    syncVoiceShortcut().then(
      () => setVoiceError(null),
      (e) => setVoiceError(`Não deu pra ligar este atalho: ${String(e)}`),
    );

  const saveVoice: AiSectionProps["onSave"] = (work, text) =>
    save(async () => {
      await work();
      await syncVoice();
    }, text);

  const onKey: AiSectionProps["onKey"] = async (baseUrl, saved) => {
    await saveVoice(() => keyChanged(baseUrl, saved), saved ? "Chave salva" : "Chave removida");
    setKeyVersion((v) => v + 1);
  };

  const changeMode = (next: AiMode) => {
    setTextRoute(null);
    setMode(next);
    void save(() => setAiMode(next));
  };

  const changeShortcut = async (accel: string) => {
    try {
      const s = await invoke<ShortcutStatus>("set_shortcut", { accelerator: accel });
      setShortcut(s.accelerator);
      setShortcutError(null);
      say("Salvo");
    } catch (err) {
      setShortcutError(`Não deu pra usar ${accel}: ${String(err)}`);
    }
  };

  const changeVoiceShortcut = (accel: string) => {
    if (accel === shortcut || conflictsWithTyping(accel)) return setVoiceError(`${accel} já tem outro uso.`);
    void inOrder(() => syncVoiceShortcut(accel)).then(
      () => {
        setVoiceShortcut(accel);
        setVoiceError(null);
        void save(() => setSetting("audio_shortcut", accel));
      },
      (err) => setVoiceError(`Não deu pra usar ${accel}: ${String(err)}`),
    );
  };

  const changeAutostart = async (on: boolean) => {
    setAutostart(on);
    setAutostartError("");
    try {
      await (on ? enable() : disable());
      say("Salvo");
    } catch {
      setAutostart(!on);
      setAutostartError("O sistema não deixou mudar isso agora.");
    }
  };

  const close = () => {
    // Um endereço digitado só é salvo ao sair do campo.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onClose();
    void inOrder(async () => void processQueue());
  };

  const move = (e: React.KeyboardEvent) => {
    const last = TABS.length - 1;
    const i = TABS.findIndex((t) => t.id === tab);
    const to = { ArrowDown: i === last ? 0 : i + 1, ArrowUp: i === 0 ? last : i - 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setTab(TABS[to]!.id);
    tabRefs.current[TABS[to]!.id]?.focus();
  };

  const states: Partial<Record<Tab, string>> = {
    ai: mode === "off" ? AI_OFF.state : textRoute?.state,
    voice: voiceRoute?.state,
    notices: notices ? (notices.on ? `${notices.lead} min antes` : "Desligados") : undefined,
  };
  const section = { version: keyVersion, onKey };

  const content: Record<Tab, ReactNode> = {
    general: (
      <>
        <ShortcutField
          label="Atalho de captura"
          value={shortcut}
          help="Abre a barra de qualquer app. Clique para trocar."
          error={shortcutError}
          onRecord={changeShortcut}
        />
        <SwitchRow
          id="autostart"
          label="Abrir junto com o sistema"
          checked={autostart}
          error={autostartError}
          onChange={(on) => void changeAutostart(on)}
        />
        {nota !== null && (
          <SwitchRow
            id="nota"
            label="Nota do dia"
            help="A lista de hoje numa janela que gruda nas bordas da tela."
            checked={nota}
            onChange={(on) => void save(() => invoke("nota_show", { on }))}
          />
        )}
        {status?.wayland && (
          <p className="help foot">
            No Wayland, se o atalho não disparar, crie um atalho do sistema que rode <code>lapso --capture</code>, ou <code>lapso --voice</code> para falar.
          </p>
        )}
      </>
    ),
    ai: (
      <>
        <Segmented name="ai-mode" label="Uso da IA" value={mode} options={MODES} onChange={changeMode} />
        <RouteLine route={mode === "off" ? AI_OFF : textRoute} />
        {mode === "auto" && <AutoAi {...section} onSave={save} onRoute={setTextRoute} />}
        {mode === "one" && <AiSettings {...section} kind={TEXT_AI} onSave={save} onRoute={setTextRoute} />}
        {(mode === "auto" || mode === "one") && (
          <>
            <h3>Conversa</h3>
            <SwitchRow
              id="ai-chat"
              label="Conversar e mudar meus itens"
              help="Para pedidos como “joga o resto pra amanhã”. A IA passa a receber os títulos e horários dos seus itens."
              checked={chat}
              onChange={(on) => {
                setChat(on);
                void save(() => setSetting("ai_chat", on ? "1" : "0"));
              }}
            />
            {chat &&
              OPTIONAL_TOOLS.map((t) => (
                <SwitchRow
                  key={t.id}
                  sub
                  id={`ai-tool-${t.id}`}
                  label={t.label}
                  checked={!toolsOff.includes(t.id)}
                  onChange={(on) => {
                    const next = on ? toolsOff.filter((x) => x !== t.id) : [...toolsOff, t.id];
                    setToolsOff(next);
                    void save(() => setSetting("ai_tools_off", next.join(",")));
                  }}
                />
              ))}
            <AiUses />
          </>
        )}
      </>
    ),
    voice: (
      <>
        <RouteLine route={voiceRoute} />
        <AiSettings {...section} kind={AUDIO_AI} onSave={saveVoice} onRoute={setVoiceRoute}>
          <h3>Microfone</h3>
          <Row wide label="Entrada de som" labelId="mic-label" htmlFor="mic">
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
              onChange={(next) => {
                setMic(next);
                void save(() => setSetting("audio_mic", next));
              }}
            />
          </Row>
          <ShortcutField
            label="Atalho para falar"
            value={voiceShortcut}
            help="Abre a barra já ouvindo, de qualquer app. Aperte de novo para terminar."
            error={voiceError}
            onRecord={changeVoiceShortcut}
          />
        </AiSettings>
      </>
    ),
    notices: (
      <NoticeSettings
        value={notices ?? DEFAULT_NOTICES}
        onChange={(next) => {
          setNotices(next);
          void save(() => saveNoticeSettings(next));
        }}
      />
    ),
    data: <DataSettings />,
  };

  return (
    <div
      className="settings"
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
        e.stopPropagation();
      }}
    >
      <div className="side">
        <button className="nav back" onClick={close}>
          <Icon name="back" /> Voltar <span className="k">Esc</span>
        </button>
        <div role="tablist" aria-label="Seções" aria-orientation="vertical" onKeyDown={move}>
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              role="tab"
              id={`tab-${t.id}`}
              className={`nav${tab === t.id ? " on" : ""}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={(e) => {
                setTab(t.id);
                e.currentTarget.focus();
              }}
            >
              <Icon name={t.icon} /> {t.label} <small>{states[t.id]}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="settings-main" ref={mainRef}>
        {TABS.map((t) => (
          <section key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`title-${t.id}`} hidden={tab !== t.id}>
            <h2 id={`title-${t.id}`}>{t.label}</h2>
            <p className="lead">{t.lead}</p>
            {content[t.id]}
          </section>
        ))}
      </div>
      <div className={`save-status${message ? " on" : ""}${message?.failed ? " error" : ""}`} role="status">
        {message?.text}
      </div>
    </div>
  );
}
