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
  parse,
  toISODate,
  type ParsedItem,
} from "@lapso/core";
import { Icon } from "../app/Icon";
import { classifyRemote, getAiConfig, type AiConfig } from "../lib/ai";
import { notifyChanged, saveCapture, saveRawToInbox } from "../lib/db";

/** Igual à largura da janela `capture` no tauri.conf.json: a barra tem 620 e o resto é a sombra. */
const WIDTH = 668;
const CONFIRM_MS = 700;
/** Pausa na digitação antes de pedir a prévia da IA. */
const AI_DEBOUNCE_MS = 550;

interface AiPreview {
  text: string;
  items: ParsedItem[];
}

function when(item: ParsedItem, today: string): string {
  const parts: string[] = [];
  if (item.date) parts.push(formatDay(item.date, today));
  if (item.time) parts.push(item.time);
  if (item.durationMin && item.time) parts.push(formatDuration(item.durationMin));
  return parts.join(" · ");
}

interface Saved {
  title: string;
  detail: string;
  /** Quantos itens além do primeiro. */
  more: number;
}

function destinationText(item: ParsedItem, today: string): string {
  const dest = destinationFor(item, today);
  if (dest !== "inbox") return DESTINATION_LABEL[dest];
  const why = item.confidence < LOW_CONFIDENCE ? "incerto" : "sem data";
  return `Inbox · ${why}`;
}

export function Capture() {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ai, setAi] = useState<AiPreview | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);
  const generationRef = useRef(0);
  const confirmationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelAiPreview = useRef<(() => void) | undefined>(undefined);

  const trimmed = text.trim();
  const today = toISODate(new Date());
  const local = useMemo(() => (trimmed ? parse(trimmed) : []), [trimmed]);
  const aiFresh = ai !== null && ai.text === trimmed;
  const preview = aiFresh ? ai.items : local;

  const invalidate = useCallback(() => {
    generationRef.current++;
    clearTimeout(confirmationTimer.current);
    confirmationTimer.current = undefined;
    cancelAiPreview.current?.();
  }, []);

  const reset = useCallback(() => {
    invalidate();
    setText("");
    setSaved(null);
    setSaveError(false);
    setAi(null);
    setAiLoading(false);
    savingRef.current = false;
    setSaving(false);
  }, [invalidate]);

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
      const config = await getAiConfig();
      if (generation === generationRef.current) setCfg(config);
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

  // Prévia da IA enquanto digita, quando há servidor configurado.
  useEffect(() => {
    if (!cfg || !trimmed || saved !== null) return;
    if (ai?.text === trimmed) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setAiLoading(true);
      try {
        const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(8000)]);
        const items = await classifyRemote(cfg, trimmed, new Date(), signal);
        if (!ctrl.signal.aborted && items.length) setAi({ text: trimmed, items });
      } catch {
        // Sem IA agora: o parser local segue valendo e a fila tenta depois.
      } finally {
        if (!ctrl.signal.aborted) setAiLoading(false);
      }
    }, AI_DEBOUNCE_MS);
    const cancel = () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    cancelAiPreview.current = cancel;
    return () => {
      cancel();
      cancelAiPreview.current = undefined;
    };
  }, [cfg, trimmed, saved, ai]);

  const close = useCallback(() => {
    invoke("hide_capture");
    reset();
  }, [reset]);

  const save = useCallback(
    async (useAi: boolean) => {
      if (!trimmed || savingRef.current) return;
      const generation = generationRef.current;
      savingRef.current = true;
      setSaving(true);
      setSaveError(false);
      let confirmation: Saved = { title: "Salvo no Inbox", detail: "· sem IA", more: 0 };
      try {
        if (useAi && preview.length > 0) {
          const items = await saveCapture(trimmed, preview, aiFresh ? "done" : cfg ? "pending" : "skipped");
          if (!items.length) throw new Error("Nenhum item foi salvo");
          const first = preview[0]!;
          const time = when(first, today);
          confirmation = {
            title: first.title,
            detail: `${time && `· ${time} `}→ ${destinationText(first, today)}`,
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
      }, CONFIRM_MS);
    },
    [trimmed, preview, today, aiFresh, cfg, close],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (!savingRef.current) close();
    } else if (e.key === "Enter") {
      e.preventDefault();
      save(!(e.ctrlKey || e.metaKey));
    }
  };

  return (
    <div className="capture">
      <div ref={panelRef}>
        {saved !== null ? (
          <div className="pill" role="status">
            <span className="ck">
              <Icon name="check" />
            </span>
            <span className="msg">
              {saved.title} <span className="m">{saved.detail}</span>
            </span>
            {saved.more > 0 && <span className="m">+{saved.more}</span>}
          </div>
        ) : (
          <div className="cap">
            <div className="cap-in">
              <div className={`ai-ic${aiLoading ? " busy" : ""}`}>
                <Icon name="ai" />
              </div>
              <input
                ref={inputRef}
                className="cap-text"
                value={text}
                readOnly={saving}
                onChange={(e) => {
                  if (!savingRef.current) setText(e.target.value);
                }}
                onKeyDown={onKeyDown}
                placeholder="O que tá na cabeça?"
                aria-label="Capturar"
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            {saveError && (
              <div className="capture-error" role="alert">
                Não foi possível salvar. Pressione Enter ou Ctrl+Enter para tentar novamente.
              </div>
            )}
            {preview.length > 0 && (
              <div className="cap-body" aria-live="polite">
                {preview.map((item, i) => (
                  <div key={i} className={`card t-${item.type}`}>
                    <span className="dot" role="img" aria-label={TYPE_LABEL[item.type]} title={TYPE_LABEL[item.type]} />
                    <span className="ti">{item.title}</span>
                    <span className="sb">{when(item, today)}</span>
                    <span className="dest">
                      <Icon name="arrow" />
                      {destinationText(item, today)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
