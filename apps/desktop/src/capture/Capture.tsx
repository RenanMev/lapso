import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import {
  DESTINATION_LABEL,
  LOW_CONFIDENCE,
  TYPE_LABEL,
  destinationFor,
  formatDay,
  formatDuration,
  needsAi,
  noticeAt,
  parse,
  toHHMM,
  toISODate,
  type ParsedItem,
} from "@lapso/core";
import { Icon } from "../app/Icon";
import { classifyRemote, getTextAis, logAiUse, type AiConfig, type AiUse } from "../lib/ai";
import { notifyChanged, saveCapture, saveRawToInbox } from "../lib/db";
import { toAccelerator } from "../lib/shortcut";
import { Clock } from "./Clock";
import { Wave } from "./Wave";
import { useVoice } from "./useVoice";

/** Igual à largura da janela `capture` no tauri.conf.json: a barra tem 620 e o resto é a sombra. */
const WIDTH = 668;
const CONFIRM_MS = 700;
/** Com horário, dá tempo de conferir se o Lapso entendeu certo. */
const CONFIRM_TIME_MS = 2200;
/** Pausa na digitação antes de pedir a prévia da IA. */
const AI_DEBOUNCE_MS = 550;

interface AiPreview {
  text: string;
  day: string;
  use: AiUse;
  spoken: boolean;
  items: ParsedItem[];
}

function when(item: ParsedItem, today: string): string {
  const parts: string[] = [];
  const day = item.date && formatDay(item.date, today);
  if (day || item.time) parts.push([day, item.time].filter(Boolean).join(" às "));
  if (item.durationMin && item.time) parts.push(formatDuration(item.durationMin));
  if (item.moment) parts.push(item.moment);
  if (item.time && item.leadMin) {
    const at = noticeAt(item.time, item.leadMin);
    const late = item.date === today && at < toHHMM(new Date());
    parts.push(late ? "aviso na hora" : `aviso às ${at}`);
  }
  return parts.join(" · ");
}

interface Saved {
  title: string;
  when: string;
  detail: string;
  /** Quantos itens além do primeiro. */
  more: number;
}

function Keys({ hints }: { hints: Array<[key: string, action: string]> }) {
  return (
    <span className="keys">
      {hints.map(([key, action]) => (
        <span key={key}>
          <span className="k">{key}</span> {action}
        </span>
      ))}
    </span>
  );
}

function destinationText(item: ParsedItem, today: string): string {
  const dest = destinationFor(item, today);
  if (dest !== "inbox") return DESTINATION_LABEL[dest];
  const why = item.confidence < LOW_CONFIDENCE ? "incerto" : "sem data";
  return `Inbox · ${why}`;
}

const cardText = (item: ParsedItem, today: string) => [item.type, item.title, when(item, today), destinationText(item, today)].join("|");

export function Capture() {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ai, setAi] = useState<AiPreview | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [ais, setAis] = useState<AiConfig[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);
  const generationRef = useRef(0);
  const confirmationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [spoken, setSpoken] = useState(false);
  const cancelAiPreview = useRef<(() => void) | undefined>(undefined);

  const voice = useVoice((said) => {
    setSpoken(true);
    setText((t) => [t.trim(), said].filter(Boolean).join(" "));
    const input = inputRef.current;
    input?.focus();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      input?.animate([{ filter: "blur(6px)", opacity: 0.2 }, {}], { duration: 450, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    }
  });
  const cancelVoice = voice.cancel;

  const trimmed = text.trim();
  const today = toISODate(new Date());
  const local = useMemo(() => (trimmed ? parse(trimmed) : []), [trimmed, today]);
  const aiFresh = ai !== null && ai.text === trimmed && ai.day === today;
  const preview = aiFresh ? ai.items : local;
  const askAi = ais.length > 0 && needsAi(trimmed, local);
  const waiting = spoken && askAi && !aiFresh;

  const invalidate = useCallback(() => {
    generationRef.current++;
    clearTimeout(confirmationTimer.current);
    confirmationTimer.current = undefined;
    cancelAiPreview.current?.();
  }, []);

  const reset = useCallback(() => {
    invalidate();
    cancelVoice();
    setText("");
    setSaved(null);
    setSaveError(false);
    setAi(null);
    setAiLoading(false);
    setSpoken(false);
    savingRef.current = false;
    setSaving(false);
  }, [invalidate, cancelVoice]);

  // Reabrir após perder o foco preserva o rascunho e uma eventual falha.
  useEffect(() => {
    document.body.classList.add("capture-body");
    let active = true;
    const focus = () => {
      if (!active) return;
      const generation = generationRef.current;
      requestAnimationFrame(() => {
        if (generation === generationRef.current) inputRef.current?.focus();
      });
    };
    const loadConfig = async () => {
      const generation = generationRef.current;
      const found = await getTextAis();
      if (generation === generationRef.current) setAis(found);
    };
    void loadConfig();
    const un1 = listen("capture:open", () => {
      if (!active) return;
      void loadConfig();
      focus();
    });
    const un2 = getCurrentWindow().onFocusChanged(({ payload }) => payload && focus());
    focus();
    return () => {
      active = false;
      invalidate();
      un1.then((f) => f());
      un2.then((f) => f());
    };
  }, [invalidate]);

  useEffect(() => {
    if (saved === null) inputRef.current?.focus();
  }, [saved]);

  // A janela acompanha a altura do conteúdo (a área transparente não recebe clique).
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const win = getCurrentWindow();
    const ro = new ResizeObserver(() => {
      win.setSize(new LogicalSize(WIDTH, Math.ceil(el.getBoundingClientRect().height) + 48));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!askAi || saved !== null || aiFresh) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setAiLoading(true);
      try {
        const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(8000)]);
        const { items, ...use } = await classifyRemote(ais, trimmed, new Date(), signal);
        if (!ctrl.signal.aborted && items.length) setAi({ text: trimmed, day: today, spoken, items, use });
      } catch {
        // Sem IA agora: o parser local segue valendo e a fila tenta depois.
      } finally {
        if (!ctrl.signal.aborted) {
          setAiLoading(false);
          setSpoken(false);
        }
      }
    }, spoken ? 0 : AI_DEBOUNCE_MS);
    const cancel = () => {
      clearTimeout(timer);
      ctrl.abort();
      setAiLoading(false);
    };
    cancelAiPreview.current = cancel;
    return () => {
      cancel();
      cancelAiPreview.current = undefined;
    };
  }, [ais, askAi, trimmed, saved, aiFresh, today]);

  const close = useCallback(() => {
    invoke("hide_capture");
    reset();
  }, [reset]);

  const onVoice = useRef(() => {});
  onVoice.current = () => {
    if (saved !== null) reset();
    if (!savingRef.current) voice.toggle();
  };

  useEffect(() => {
    const un = listen("capture:voice", () => onVoice.current());
    return () => {
      un.then((f) => f());
    };
  }, []);

  const save = useCallback(
    async (useAi: boolean) => {
      if (!trimmed || savingRef.current) return;
      const generation = generationRef.current;
      savingRef.current = true;
      setSaving(true);
      setSaveError(false);
      let confirmation: Saved = { title: "Salvo no Inbox", when: "", detail: "· sem IA", more: 0 };
      try {
        if (useAi && preview.length > 0) {
          const items = await saveCapture(trimmed, preview, aiFresh ? "done" : askAi ? "pending" : "skipped");
          if (!items.length) throw new Error("Nenhum item foi salvo");
          if (aiFresh) void logAiUse(ai.use);
          else if (ais.length && !askAi) void logAiUse({ text: trimmed, model: "", failed: [] });
          const first = preview[0]!;
          confirmation = {
            title: first.title,
            when: when(first, today),
            detail: `→ ${destinationText(first, today)}`,
            more: items.length - 1,
          };
        } else {
          await saveRawToInbox(trimmed);
        }
      } catch {
        if (generation !== generationRef.current) return;
        savingRef.current = false;
        setSaving(false);
        setSaveError(true);
        inputRef.current?.focus();
        return;
      }
      void notifyChanged().catch((error) => console.warn("Falha ao avisar a janela principal", error));
      if (generation !== generationRef.current) return;
      setSaved(confirmation);
      confirmationTimer.current = setTimeout(() => {
        if (generation === generationRef.current) close();
      }, useAi && preview[0]?.time ? CONFIRM_TIME_MS : CONFIRM_MS);
    },
    [trimmed, preview, today, ai, ais, aiFresh, askAi, close],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (voice.phase !== "idle") voice.cancel();
      else if (!savingRef.current) close();
    } else if (toAccelerator(e) === voice.shortcut) {
      e.preventDefault();
      onVoice.current();
    } else if (e.key === "Enter" && e.target === inputRef.current) {
      e.preventDefault();
      if (voice.phase === "recording") voice.toggle();
      else if (voice.phase === "idle") save(!(e.ctrlKey || e.metaKey));
    }
  };

  const recording = voice.phase === "recording";
  const transcribing = voice.phase === "transcribing";
  const analysing = ais.length > 0 && preview.length > 0;

  return (
    <div className="capture">
      <div ref={panelRef}>
        {saved !== null ? (
          <div className="pill" role="status">
            <span className="ck">
              <Icon name="check" />
            </span>
            <span className="msg">{saved.title}</span>
            {saved.when && <b>{saved.when}</b>}
            <span className="m">{saved.detail}</span>
            {saved.more > 0 && <span className="m">+{saved.more}</span>}
          </div>
        ) : (
          <div className="cap" onKeyDown={onKeyDown}>
            <div className="cap-in">
              <div className={`ai-ic${aiLoading || waiting || transcribing ? " busy" : ""}`}>
                <Icon name={recording ? "mic" : "ai"} />
              </div>
              <textarea
                rows={1}
                ref={inputRef}
                className="cap-text"
                value={text}
                readOnly={saving}
                onChange={(e) => {
                  if (savingRef.current) return;
                  setText(e.target.value.replace(/\s*\n\s*/g, " "));
                  setSpoken(false);
                }}
                placeholder={recording ? "Pode falar…" : transcribing ? "Só um instante…" : "O que tá na cabeça?"}
                aria-label="Capturar"
                spellCheck={false}
                autoComplete="off"
              />
              {voice.enabled && !transcribing && (
                <button
                  type="button"
                  className={`cap-mic${recording ? " on" : ""}`}
                  aria-label={recording ? "Terminar de falar" : "Falar"}
                  title={`${recording ? "Terminar" : "Falar"} (${voice.shortcut})`}
                  disabled={saving}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={voice.toggle}
                >
                  <Icon name={recording ? "stop" : "mic"} />
                </button>
              )}
            </div>
            {voice.phase !== "idle" && <Wave levels={voice.levels} reading={transcribing} />}
            {saveError && (
              <div className="capture-error" role="alert">
                Não foi possível salvar. Pressione Enter ou Ctrl+Enter para tentar novamente.
              </div>
            )}
            {preview.length > 0 && (
              <div className={`cap-body${aiLoading || waiting ? " reading" : ""}`} aria-live="polite">
                {waiting && local.map((_, i) => <div key={`wait${i}`} className="card wait" aria-hidden />)}
                {!waiting &&
                  preview.map((item, i) => {
                    const refined = aiFresh && (ai.spoken || cardText(item, today) !== (local[i] && cardText(local[i], today)));
                    return (
                      <div
                        key={refined ? `ai${i}` : i}
                        className={`card t-${item.type}${refined ? " refined" : ""}`}
                        style={{ animationDelay: `${Math.min(i, 4) * 50}ms` }}
                      >
                        <span className="dot" role="img" aria-label={TYPE_LABEL[item.type]} title={TYPE_LABEL[item.type]} />
                        <span className="ti">{item.title}</span>
                        <span className="sb">{item.time ? <b>{when(item, today)}</b> : when(item, today)}</span>
                        <span className="dest">
                          <Icon name="arrow" />
                          {destinationText(item, today)}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
            <div role="status">
              {(voice.phase !== "idle" || voice.notice || analysing) && (
                <div className="cap-foot">
                  <span className="state">
                    {recording && voice.live && <span className="rec" />}
                    {recording ? (
                      voice.live ? "Ouvindo" : "Abrindo o microfone…"
                    ) : transcribing ? (
                      "Transcrevendo…"
                    ) : voice.notice ? (
                      voice.notice.text
                    ) : aiLoading || waiting ? (
                      "A IA está organizando…"
                    ) : aiFresh ? (
                      <>
                        <Icon name="check" /> Organizado pela IA
                      </>
                    ) : null}
                  </span>
                  {recording && voice.live && <Clock />}
                  {voice.phase === "idle" && voice.notice?.retry && (
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={voice.retry}>
                      Tentar de novo
                    </button>
                  )}
                  <Keys
                    hints={
                      recording
                        ? [["Enter", "terminar"], ["Esc", "cancelar"]]
                        : transcribing
                          ? [["Esc", "cancelar"]]
                          : voice.notice || !trimmed
                            ? []
                            : [["Enter", "salvar"], ["Ctrl Enter", "só anotar"]]
                    }
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
