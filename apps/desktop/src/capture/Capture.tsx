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
import { classifyRemote, getAiConfig, type AiConfig } from "../lib/ai";
import { notifyChanged, saveCapture, saveRawToInbox } from "../lib/db";

const WIDTH = 720;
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

function destinationText(item: ParsedItem, today: string): { label: string; inbox: boolean } {
  const dest = destinationFor(item, today);
  if (dest !== "inbox") return { label: DESTINATION_LABEL[dest], inbox: false };
  const why = item.confidence < LOW_CONFIDENCE ? "incerto" : "sem data";
  return { label: `Inbox · ${why}`, inbox: true };
}

export function Capture() {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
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
      let confirmation = "Salvo no Inbox";
      try {
        if (useAi && preview.length > 0) {
          const items = await saveCapture(trimmed, preview, aiFresh ? "done" : cfg ? "pending" : "skipped");
          if (!items.length) throw new Error("Nenhum item foi salvo");
          confirmation = items.length === 1 ? "Salvo" : `${items.length} itens salvos`;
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
    [trimmed, preview, aiFresh, cfg, close],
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
      <div className="capture-panel" ref={panelRef}>
        {saved !== null ? (
          <div className="saved" role="status">
            <span className="check">✓</span>
            {saved}
          </div>
        ) : (
          <>
            <div className="capture-input">
              <span className="caret" aria-hidden />
              <input
                ref={inputRef}
                value={text}
                readOnly={saving}
                onChange={(e) => {
                  if (!savingRef.current) setText(e.target.value);
                }}
                onKeyDown={onKeyDown}
                placeholder="O que você não quer esquecer?"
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
              <div className="preview" aria-live="polite">
                {preview.map((item, i) => {
                  const dest = destinationText(item, today);
                  return (
                    <div key={i} className={`preview-row t-${item.type}`}>
                      <span className="dot" />
                      <span className="preview-type">{TYPE_LABEL[item.type]}</span>
                      <span className="preview-title">{item.title}</span>
                      <span className="preview-when mono">{when(item, today)}</span>
                      <span className={`dest${dest.inbox ? " inbox" : ""}`}>→ {dest.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="capture-footer">
              <span>
                <kbd>↵</kbd> salvar
              </span>
              <span>
                <kbd>Ctrl</kbd> <kbd>↵</kbd> só no Inbox
              </span>
              <span>
                <kbd>Esc</kbd> fechar
              </span>
              <span className="spacer" />
              {trimmed && (
                <span className={`source${aiFresh ? " ai" : ""}${aiLoading ? " loading" : ""}`}>
                  <span className="pulse" />
                  {aiFresh ? "IA" : cfg ? (aiLoading ? "IA analisando" : "prévia local") : "parser local"}
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
