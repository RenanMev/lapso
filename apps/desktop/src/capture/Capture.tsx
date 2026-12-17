import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import {
  DESTINATION_LABEL,
  LOW_CONFIDENCE,
  TYPE_LABEL,
  destinationFor,
  formatDay,
  formatDuration,
  goalText,
  needsAi,
  noticeAt,
  parse,
  splitLines,
  toHHMM,
  toISODate,
  type ParsedItem,
  type Turn,
} from "@lapso/core";
import { Icon } from "../app/Icon";
import { conversation, isAsk, type Change } from "../lib/agent";
import { classifyRemote, explainAi, getTextAis, logAiUse, type AiConfig, type AiUse } from "../lib/ai";
import { recordCapture, undo } from "../lib/actions";
import { getSetting, notifyChanged, saveCaptures, saveRawToInbox, type NewCapture } from "../lib/db";
import { toAccelerator } from "../lib/shortcut";
import { Clock } from "./Clock";
import { Wave } from "./Wave";
import { useVoice } from "./useVoice";

/** Igual à largura da janela `capture` no tauri.conf.json: a barra tem 620 e o resto é a sombra. */
const WIDTH = 668;
const CONFIRM_MS = 700;
/** Tempo para conferir o que foi salvo e, se preciso, abrir ou desfazer. Com o mouse em cima, a barra espera. */
const CONFIRM_SAVED_MS = 2600;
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
  if (item.type === "goal") return goalText(item, today);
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

/** Um pedido à IA e o que ela propôs. */
interface Talk {
  turns: Turn[];
  reply: string;
  changes: Change[];
  /** As mudanças que a pessoa desmarcou. */
  off: number[];
}

interface Saved {
  title: string;
  when: string;
  detail: string;
  /** Quantos itens além do primeiro. */
  more: number;
  /** O primeiro item salvo: Abrir mostra ele no Lapso, Desfazer descarta a captura. */
  itemId?: string;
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

const cardText = (item: ParsedItem, today: string) => [item.type, item.title, item.body, when(item, today), destinationText(item, today)].join("|");

export function Capture() {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ai, setAi] = useState<AiPreview | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [ais, setAis] = useState<AiConfig[]>([]);
  const [chat, setChat] = useState(false);
  const [talk, setTalk] = useState<Talk | null>(null);
  const [thinking, setThinking] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const ask = useRef(conversation());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef(text);
  textRef.current = text;
  /** O que havia na barra quando ela fechou, para o ↑ trazer de volta. */
  const lastText = useRef("");
  const panelRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);
  const generationRef = useRef(0);
  const confirmationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [spoken, setSpoken] = useState(false);
  const cancelAiPreview = useRef<(() => void) | undefined>(undefined);

  const voice = useVoice((said) => {
    setSpoken(true);
    setText((t) => [t.trim(), said.replace(/\s*\n\s*/g, " ")].filter(Boolean).join(" "));
    const input = inputRef.current;
    input?.focus();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      input?.animate([{ filter: "blur(6px)", opacity: 0.2 }, {}], { duration: 450, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    }
  });
  const cancelVoice = voice.cancel;

  const trimmed = text.trim();
  const today = toISODate(new Date());
  const lines = useMemo(() => splitLines(text).map((raw) => ({ raw, parsed: parse(raw) })), [text, today]);
  const local = useMemo(() => lines.flatMap((l) => l.parsed), [lines]);
  const list = lines.length > 1;
  const aiFresh = ai !== null && ai.text === trimmed && ai.day === today;
  const preview = aiFresh ? ai.items : local;
  const asking = chat && ais.length > 0 && !chatError && (talk !== null || (!list && isAsk(trimmed)));
  // Numa lista, a IA refina cada linha depois de salvar, pela fila.
  const askAi = !asking && !list && ais.length > 0 && needsAi(trimmed, local);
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
    if (textRef.current.trim()) lastText.current = textRef.current;
    setText("");
    setSaved(null);
    setSaveError(false);
    setAi(null);
    setAiLoading(false);
    setTalk(null);
    setThinking(false);
    setChatError(null);
    ask.current = conversation();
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
      const [found, chatting] = await Promise.all([getTextAis(), getSetting("ai_chat")]);
      if (generation !== generationRef.current) return;
      setAis(found);
      setChat(chatting === "1");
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

  /** Fecha depois de um tempo, se a barra ainda estiver no mesmo aviso. */
  const closeLater = useCallback(
    (ms: number) => {
      const generation = generationRef.current;
      window.clearTimeout(confirmationTimer.current);
      confirmationTimer.current = setTimeout(() => generation === generationRef.current && close(), ms);
    },
    [close],
  );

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
          const captures: NewCapture[] = list
            ? lines.map((l) => ({ ...l, aiStatus: ais.length && needsAi(l.raw, l.parsed) ? "pending" : "skipped" }))
            : [{ raw: trimmed, parsed: preview, aiStatus: aiFresh ? "done" : askAi ? "pending" : "skipped" }];
          const items = await saveCaptures(captures);
          if (!items.length) throw new Error("Nenhum item foi salvo");
          recordCapture([...new Set(items.map((i) => i.captureId))], items.length === 1 ? "Capturado" : `Capturados ${items.length} itens`).catch((e) => console.warn("Falha ao guardar o histórico", e));
          if (aiFresh) void logAiUse(ai.use);
          else if (ais.length && !askAi && !list) void logAiUse({ text: trimmed, model: "", failed: [] });
          const first = preview[0]!;
          confirmation = {
            title: first.title,
            when: when(first, today),
            detail: `→ ${destinationText(first, today)}`,
            more: items.length - 1,
            itemId: items[0]!.id,
          };
        } else {
          const item = await saveRawToInbox(trimmed);
          recordCapture(item.captureId, "Capturado").catch((e) => console.warn("Falha ao guardar o histórico", e));
          confirmation.itemId = item.id;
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
      closeLater(CONFIRM_SAVED_MS);
    },
    [trimmed, lines, list, preview, today, ai, ais, aiFresh, askAi, closeLater],
  );

  /** Desfaz a captura que acabou de ser salva, pela barra ou com Ctrl+Z. */
  const undoSaved = useCallback(async () => {
    window.clearTimeout(confirmationTimer.current);
    try {
      const label = await undo();
      void notifyChanged().catch((error) => console.warn("Falha ao avisar a janela principal", error));
      setSaved({ title: label ? "Desfeito" : "Nada pra desfazer", when: "", detail: "", more: 0 });
    } catch {
      setSaved({ title: "Não foi possível desfazer", when: "", detail: "", more: 0 });
    }
    closeLater(CONFIRM_MS);
  }, [closeLater]);

  const openSaved = useCallback(
    (id: string) => {
      void emit("notice", { action: "open", item: id });
      void invoke("show_main");
      close();
    },
    [close],
  );

  // Logo depois de salvar, o Ctrl+Z da barra desfaz a captura.
  useEffect(() => {
    if (!saved?.itemId) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void undoSaved();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saved, undoSaved]);

  const send = async () => {
    const generation = generationRef.current;
    const turns: Turn[] = [...(talk ? [...talk.turns, { role: "assistant" as const, text: talk.reply }] : []), { role: "user", text: trimmed }];
    setThinking(true);
    try {
      const { reply, changes, ...use } = await ask.current(ais, turns);
      if (generation !== generationRef.current) return;
      const before = talk?.changes ?? [];
      const optional = changes.flatMap((c, i) => (c.optional ? [before.length + i] : []));
      setTalk({ turns, reply, changes: [...before, ...changes], off: [...(talk?.off ?? []), ...optional] });
      setText("");
      void logAiUse(use);
    } catch (e) {
      if (generation === generationRef.current) setChatError(`${explainAi(e, false)} Enter anota como item.`);
    } finally {
      if (generation === generationRef.current) setThinking(false);
    }
  };

  // Quem grava é a janela principal, para o Ctrl+Z de lá desfazer.
  const apply = () => {
    const chosen = talk!.changes.filter((_, i) => !talk!.off.includes(i));
    if (!chosen.length) return close();
    for (const c of chosen) {
      if (c.message) void writeText(c.message);
      if (c.url) void openUrl(c.url);
    }
    const kept = chosen.filter((c) => c.id || c.create);
    if (kept.length) void emit("agent:apply", { changes: kept, raw: talk!.turns[0]!.text });
    const copied = chosen.some((c) => c.message);
    setSaved({ title: copied ? "Mensagem copiada" : "Pronto", when: "", detail: kept.length ? "· Ctrl Z desfaz no Lapso" : "", more: 0 });
    const generation = generationRef.current;
    confirmationTimer.current = setTimeout(() => generation === generationRef.current && close(), CONFIRM_MS);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (voice.phase !== "idle") voice.cancel();
      else if (!savingRef.current) close();
    } else if (toAccelerator(e) === voice.shortcut) {
      e.preventDefault();
      onVoice.current();
    } else if (e.key === "ArrowUp" && e.target === inputRef.current && !text && !talk && voice.phase === "idle" && lastText.current) {
      e.preventDefault();
      setText(lastText.current);
    } else if (e.key === "Enter" && !e.shiftKey && e.target === inputRef.current) {
      e.preventDefault();
      if (voice.phase === "recording") voice.toggle();
      else if (voice.phase !== "idle" || thinking) return;
      else if (asking && !(e.ctrlKey || e.metaKey)) void (trimmed ? send() : talk && apply());
      else save(!(e.ctrlKey || e.metaKey));
    }
  };

  const recording = voice.phase === "recording";
  const transcribing = voice.phase === "transcribing";
  const analysing = (ais.length > 0 && preview.length > 0) || asking || list;

  return (
    <div className="capture">
      <div ref={panelRef}>
        {saved !== null ? (
          <div
            className="pill"
            role="status"
            onMouseEnter={() => window.clearTimeout(confirmationTimer.current)}
            onMouseLeave={() => closeLater(CONFIRM_MS)}
          >
            <span className="ck">
              <Icon name="check" />
            </span>
            <span className="msg">{saved.title}</span>
            {saved.when && <b>{saved.when}</b>}
            <span className="m">{saved.detail}</span>
            {saved.more > 0 && <span className="m">+{saved.more}</span>}
            {saved.itemId && (
              <>
                <button className="toast-undo" onClick={() => openSaved(saved.itemId!)}>
                  Abrir
                </button>
                <button className="toast-undo" onClick={() => void undoSaved()}>
                  Desfazer <span className="k">Ctrl Z</span>
                </button>
              </>
            )}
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
                  setText(e.target.value);
                  setChatError(null);
                  setSpoken(false);
                }}
                placeholder={recording ? "Pode falar…" : transcribing ? "Só um instante…" : talk ? "Responda, se quiser" : "O que tá na cabeça?"}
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
            {chatError && (
              <div className="capture-error" role="alert">
                {chatError}
              </div>
            )}
            {saveError && (
              <div className="capture-error" role="alert">
                Não foi possível salvar. Pressione Enter ou Ctrl+Enter para tentar novamente.
              </div>
            )}
            {asking && talk && (
              <div className="cap-body cap-talk" aria-live="polite">
                <p>{talk.reply || "Pronto."}</p>
                {talk.changes.map((c, i) => (
                  <label key={i} className="cap-change">
                    <input
                      type="checkbox"
                      checked={!talk.off.includes(i)}
                      onChange={() => setTalk({ ...talk, off: talk.off.includes(i) ? talk.off.filter((x) => x !== i) : [...talk.off, i] })}
                    />
                    {c.text}
                  </label>
                ))}
              </div>
            )}
            {preview.length > 0 && !asking && (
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
                        {item.body && <span className="bd">{item.body.replace(/\n/g, " · ")}</span>}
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
                    ) : thinking ? (
                      "A IA está vendo…"
                    ) : asking ? (
                      talk ? null : "Pedido para a IA"
                    ) : aiLoading || waiting ? (
                      "A IA está organizando…"
                    ) : aiFresh ? (
                      <>
                        <Icon name="check" /> Organizado pela IA
                      </>
                    ) : list ? (
                      `${lines.length} linhas, ${local.length} itens`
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
                          : asking && !trimmed
                            ? talk?.changes.length
                              ? [["Enter", "aplicar"], ["Esc", "fechar"]]
                              : [["Esc", "fechar"]]
                            : voice.notice || !trimmed
                              ? []
                              : asking
                                ? [["Enter", "pedir"], ["Ctrl Enter", "só anotar"]]
                                : list
                                  ? [["Enter", `salvar os ${local.length}`], ["Shift Enter", "nova linha"], ["Ctrl Enter", "só anotar"]]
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
