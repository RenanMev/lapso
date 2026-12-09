import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { tinykeys } from "tinykeys";
import { formatDayLong, toHHMM, toISODate, type Area, type Item } from "@lapso/core";
import * as actions from "../lib/actions";
import { processQueue } from "../lib/ai";
import { loadItems, onChanged } from "../lib/db";
import { buildView, inboxCount, navigable, pickTarget, type View } from "../lib/views";
import { FocusCard } from "./FocusCard";
import { ItemRow } from "./ItemRow";
import { Palette, viewActions, type PaletteAction } from "./Palette";
import { Settings, type ShortcutStatus } from "./Settings";
import { Sidebar } from "./Sidebar";

const TITLES: Record<View, string> = { today: "Hoje", inbox: "Inbox", upcoming: "Próximos", notes: "Notas" };
const AI_POLL_MS = 30_000;

function useNow(intervalMs = 15_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const EMPTY: Record<Exclude<View, "today">, React.ReactNode> = {
  inbox: <>Inbox zerado. Aqui chegam capturas de baixa confiança e tarefas ou lembretes sem data.</>,
  upcoming: <>Nada nos próximos 7 dias.</>,
  notes: (
    <>
      Nenhuma nota. Comece a captura com <span className="mono">ideia:</span> ou <span className="mono">nota:</span>.
    </>
  ),
};

export function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [view, setView] = useState<View>("today");
  const [area, setArea] = useState<Area | null>(null);
  const [revealedId, setRevealedId] = useState<string>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(["done"]));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** `undo`: a ação entrou no histórico, então o Ctrl+Z tem o que desfazer. */
  const [toast, setToast] = useState<{ msg: string; undo: boolean } | null>(null);
  const [shortcut, setShortcut] = useState<ShortcutStatus | null>(null);
  const toastTimer = useRef<number>(undefined);
  const now = useNow();
  const today = toISODate(now);

  const reload = useCallback(() => loadItems().then(setItems), []);

  // Dados, fila da IA e status do atalho.
  useEffect(() => {
    reload();
    processQueue();
    const unChanged = onChanged(() => {
      reload();
      processQueue();
    });
    const poll = setInterval(processQueue, AI_POLL_MS);
    const online = () => processQueue();
    window.addEventListener("online", online);
    invoke<ShortcutStatus>("get_shortcut_status").then(setShortcut);
    const unShortcut = listen<ShortcutStatus>("shortcut-status", (e) => setShortcut(e.payload));
    return () => {
      unChanged.then((f) => f());
      unShortcut.then((f) => f());
      clearInterval(poll);
      window.removeEventListener("online", online);
    };
  }, [reload]);

  const model = useMemo(() => buildView(view, items, now, area, revealedId), [view, items, now, area, revealedId]);
  const nav = useMemo(() => navigable(model, collapsed), [model, collapsed]);
  const selected = nav.find((i) => i.id === selectedId) ?? nav[0] ?? null;

  const counts = useMemo<Record<View, number>>(() => {
    const t = buildView("today", items, now, area);
    return {
      today: (t.focus ? 1 : 0) + t.sections.filter((s) => s.id !== "done").reduce((n, s) => n + s.items.length, 0),
      inbox: inboxCount(area ? items.filter((i) => i.area === area) : items),
      upcoming: 0,
      notes: 0,
    };
  }, [items, now, area]);

  const showToast = useCallback((msg: string, undo = true) => {
    setToast({ msg, undo });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const move = useCallback(
    (delta: number) => {
      if (!nav.length) return;
      const idx = selected ? nav.indexOf(selected) : -1;
      const next = nav[Math.max(0, Math.min(nav.length - 1, idx + delta))]!;
      setSelectedId(next.id);
    },
    [nav, selected],
  );

  /** Roda uma gravação; em falha avisa sem fingir sucesso e devolve `null`. */
  const persist = useCallback(
    async <T,>(p: Promise<T>): Promise<T | null> => {
      try {
        const result = await p;
        void reload().catch((error) => console.warn("Falha ao recarregar itens", error));
        return result;
      } catch (e) {
        if (e instanceof actions.ItemGoneError) {
          setSelectedId(null);
          setEditingId(null);
          reload();
          showToast(e.message, false);
        } else {
          showToast("Não foi possível salvar. Tente de novo.", false);
        }
        return null;
      }
    },
    [reload, showToast],
  );

  /** Depois de uma ação que tira o item da lista, a seleção vai pro vizinho. */
  const act = useCallback(
    async (fn: (i: Item) => Promise<string>) => {
      if (!selected) return;
      const idx = nav.indexOf(selected);
      const neighbor = nav[idx + 1] ?? nav[idx - 1];
      const label = await persist(fn(selected));
      if (label === null) return;
      if (neighbor) setSelectedId(neighbor.id);
      showToast(label);
    },
    [selected, nav, persist, showToast],
  );

  const goTo = useCallback((v: View) => {
    setView(v);
    setRevealedId(undefined);
    setSelectedId(null);
    setEditingId(null);
  }, []);

  const doUndo = useCallback(async () => {
    const label = await persist(actions.undo().then((l) => ({ l })));
    if (label === null) return;
    showToast(label.l ? `Desfeito: ${label.l.toLowerCase()}` : "Nada pra desfazer", false);
  }, [persist, showToast]);

  const capture = useCallback(() => invoke("show_capture"), []);

  const modal = paletteOpen || settingsOpen || editingId !== null;

  useEffect(() => {
    const guard = (fn: () => void) => (e: KeyboardEvent) => {
      if (modal) return;
      e.preventDefault();
      fn();
    };
    return tinykeys(window, {
      j: guard(() => move(1)),
      ArrowDown: guard(() => move(1)),
      k: guard(() => move(-1)),
      ArrowUp: guard(() => move(-1)),
      x: guard(() => act(actions.toggleDone)),
      d: guard(() => act(actions.deferToTomorrow)),
      t: guard(() => act(actions.bringToToday)),
      e: guard(() => selected && setEditingId(selected.id)),
      // Enter no CTA do vazio é do botão; nos demais focos (ex.: barra lateral) age no item.
      Enter: (e) => {
        if (e.target instanceof HTMLElement && e.target.classList.contains("empty-action")) return;
        guard(() => (view === "inbox" ? act(actions.acceptSuggestion) : selected && setEditingId(selected.id)))(e);
      },
      Backspace: guard(() => view === "inbox" && act(actions.discard)),
      Delete: guard(() => act(actions.discard)),
      "g h": guard(() => goTo("today")),
      "g i": guard(() => goTo("inbox")),
      "g p": guard(() => goTo("upcoming")),
      "g n": guard(() => goTo("notes")),
      // Dentro do app, N duas vezes abre a captura.
      "n n": guard(capture),
      "$mod+z": guard(doUndo),
      "$mod+k": (e) => {
        e.preventDefault();
        setSettingsOpen(false);
        setPaletteOpen((o) => !o);
      },
    });
  }, [modal, move, act, selected, view, goTo, capture, doUndo]);

  const paletteActions: PaletteAction[] = [
    ...(selected
      ? ([
          { id: "done", label: selected.status === "done" ? "Reabrir" : "Concluir", keys: "X", run: () => act(actions.toggleDone) },
          { id: "defer", label: "Adiar pra amanhã", keys: "D", run: () => act(actions.deferToTomorrow) },
          { id: "today", label: "Trazer pra hoje", keys: "T", run: () => act(actions.bringToToday) },
          { id: "edit", label: "Editar título", keys: "E", run: () => setEditingId(selected.id) },
          ...(selected.inInbox
            ? [{ id: "accept", label: "Aceitar sugestão", keys: "↵", run: () => act(actions.acceptSuggestion) }]
            : []),
          { id: "discard", label: selected.inInbox ? "Descartar" : "Excluir", keys: selected.inInbox ? "⌫" : "Del", run: () => act(actions.discard) },
        ] as const).map((a) => ({ ...a, group: "Item selecionado" as const }))
      : []),
    ...viewActions(goTo),
    { id: "capture", label: "Capturar", keys: "N N", group: "App", run: capture },
    { id: "undo", label: "Desfazer", keys: "Ctrl Z", group: "App", run: doUndo },
    { id: "settings", label: "Configurações", group: "App", run: () => setSettingsOpen(true) },
  ];

  const shortcutKeys = (shortcut?.accelerator ?? "Ctrl+Alt+N").replace(/\+/g, " ");
  const shortcutProblem = shortcut && (!shortcut.registered || shortcut.wayland);

  const rowProps = (item: Item) => ({
    item,
    view,
    now,
    today,
    selected: selected?.id === item.id,
    editing: editingId === item.id,
    onSelect: () => setSelectedId(item.id),
    onToggle: () => persist(actions.toggleDone(item)).then((label) => label !== null && showToast(label)),
    onRename: (title: string) => {
      setEditingId(null);
      persist(actions.rename(item, title)).then((label) => label !== null && showToast(label));
    },
    onCancelEdit: () => setEditingId(null),
  });

  const empty = !model.focus && model.sections.every((s) => s.items.length === 0);

  return (
    <div className="app">
      <Sidebar
        view={view}
        area={area}
        counts={counts}
        shortcut={shortcutKeys}
        onView={goTo}
        onArea={(nextArea) => {
          if (nextArea !== area) setRevealedId(undefined);
          setArea(nextArea);
        }}
        onCapture={capture}
        onSettings={() => setSettingsOpen(true)}
      />
      <main className="main">
        {shortcutProblem && (
          <div className="banner" role="alert">
            {!shortcut.registered ? (
              <>
                O atalho <span className="mono">{shortcut.accelerator}</span> não pôde ser registrado
                {shortcut.error ? ` (${shortcut.error})` : ""}. Troque em Configurações
                {shortcut.wayland ? <> ou ligue <code>lapso --capture</code> a um atalho do sistema</> : null}.
              </>
            ) : (
              <>
                No Wayland o atalho global pode não disparar com outros apps em foco. Se acontecer, crie um atalho do
                sistema que rode <code>lapso --capture</code>.
              </>
            )}
          </div>
        )}
        <header className="header">
          <h1>{TITLES[view]}</h1>
          {view === "today" && <span className="sub">{formatDayLong(today)}</span>}
          {area && <span className="chip">{area}</span>}
          <span className="clock mono">{toHHMM(now)}</span>
        </header>
        {/* Vazio não é lista: sem listbox, o CTA não fica dentro de um papel que só aceita opções. */}
        <div className="content" role={empty ? undefined : "listbox"} aria-label={empty ? undefined : TITLES[view]}>
          {model.focus && (
            <FocusCard
              focus={model.focus}
              now={now}
              selected={selected?.id === model.focus.item.id}
              onSelect={() => setSelectedId(model.focus!.item.id)}
            />
          )}
          {model.sections.map((s) => {
            if (!s.items.length) return null;
            const isCollapsed = s.collapsible && collapsed.has(s.id);
            const year = s.id.slice(0, 4);
            const title = view === "upcoming"
              ? formatDayLong(s.id) + (s.revealed && year !== today.slice(0, 4) ? ` de ${year}` : "")
              : s.title;
            return (
              <section key={s.id}>
                {title &&
                  (s.collapsible ? (
                    <button
                      className="section-title"
                      onClick={() =>
                        setCollapsed((c) => {
                          const n = new Set(c);
                          n.has(s.id) ? n.delete(s.id) : n.add(s.id);
                          return n;
                        })
                      }
                      aria-expanded={!isCollapsed}
                    >
                      {isCollapsed ? "▸" : "▾"} {title} <span className="n">{s.items.length}</span>
                    </button>
                  ) : (
                    <div className="section-title">
                      {title} <span className="n">{s.items.length}</span>
                      {s.revealed && <span className="search-reveal">Aberto pela busca · além de 7 dias</span>}
                    </div>
                  ))}
                {!isCollapsed && s.items.map((item) => <ItemRow key={item.id} {...rowProps(item)} />)}
              </section>
            );
          })}
          {empty && (
            <div className="empty">
              {view === "today" ? (
                <>
                  Nada pra hoje.
                  <button className="btn empty-action" onClick={capture}>
                    Capturar
                    <span className="keys">
                      <kbd>N</kbd>
                      <kbd>N</kbd>
                    </span>
                  </button>
                </>
              ) : (
                EMPTY[view]
              )}
            </div>
          )}
        </div>
      </main>

      {paletteOpen && (
        <Palette
          actions={paletteActions}
          items={items.filter((i) => i.status === "open")}
          onClose={() => setPaletteOpen(false)}
          onPickItem={(i) => {
            const target = pickTarget(i, today);
            setView(target.view);
            setRevealedId(target.revealedId);
            setArea(null);
            setSelectedId(i.id);
          }}
        />
      )}
      {settingsOpen && <Settings status={shortcut} onClose={() => setSettingsOpen(false)} />}
      {toast && (
        <div className="toast" role="status">
          {toast.msg}
          {toast.undo && (
            <span className="undo">
              <kbd>Ctrl</kbd> <kbd>Z</kbd> desfaz
            </span>
          )}
        </div>
      )}
    </div>
  );
}
