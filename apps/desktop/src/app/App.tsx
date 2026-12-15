import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { tinykeys } from "tinykeys";
import { AREAS, ITEM_TYPES, TYPE_LABEL, formatDuration, toHHMM, toISODate, type Area, type Item } from "@lapso/core";
import * as actions from "../lib/actions";
import type { Change } from "../lib/agent";
import { processQueue } from "../lib/ai";
import { syncVoiceShortcut } from "../lib/audio";
import { copyText } from "../lib/copy";
import { editPatch, parseDuration, parseTime } from "../lib/edit";
import { addSpent, loadItems, onChanged } from "../lib/db";
import { suggestions, timeOn, type Suggestion } from "../lib/inbox";
import { agenda, freeSlots, type DayPlan } from "../lib/plan";
import { bounds, buildView, dayHeading, dayText, inboxCount, navigable, nextDays, pickTarget, type View } from "../lib/views";
import { relief } from "../lib/week";
import { FocusMode } from "./FocusMode";
import { Icon } from "./Icon";
import { ItemMenu, type MenuEntry } from "./ItemMenu";
import { ItemRow } from "./ItemRow";
import { Palette, viewActions, type PaletteAction } from "./Palette";
import { Plan } from "./Plan";
import { Settings, type ShortcutStatus } from "./Settings";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { Timeline } from "./Timeline";
import { TitleBar } from "./TitleBar";
import { Week, WeekTip } from "./Week";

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
  const [planning, setPlanning] = useState(false);
  const [focused, setFocused] = useState<Item | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [revealedId, setRevealedId] = useState<string>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(["done"]));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Menu do item, aberto no clique direito ou pelo teclado. */
  const [menu, setMenu] = useState<{ item: Item; at: { x: number; y: number }; selection: string; open?: string } | null>(
    null,
  );
  const [ignoredDays, setIgnoredDays] = useState<ReadonlySet<string>>(new Set());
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
    syncVoiceShortcut().catch((e) => console.warn("Atalho de voz indisponível", e));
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
  const nav = useMemo(() => (planning ? [] : navigable(model, collapsed)), [planning, model, collapsed]);
  const selected = nav.find((i) => i.id === selectedId) ?? nav[0] ?? null;

  const choices = useMemo(
    () => (view === "inbox" && selected ? suggestions(selected, items, now) : []),
    [view, selected, items, now],
  );

  const tip = useMemo(
    () => (view === "upcoming" ? relief(items, now, ignoredDays) : null),
    [view, items, now, ignoredDays],
  );

  const inbox = useMemo(() => inboxCount(area ? items.filter((i) => i.area === area) : items), [items, area]);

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
    async (fn: (i: Item) => Promise<string>, item = selected) => {
      if (!item) return;
      const idx = nav.indexOf(item);
      const neighbor = nav[idx + 1] ?? nav[idx - 1];
      const label = await persist(fn(item));
      if (label === null) return;
      if (neighbor) setSelectedId(neighbor.id);
      showToast(label);
    },
    [selected, nav, persist, showToast],
  );

  const goTo = useCallback((v: View) => {
    setView(v);
    setPlanning(false);
    setRevealedId(undefined);
    setSelectedId(null);
    setEditingId(null);
  }, []);

  const showItem = useCallback(
    (item: Item) => {
      const target = pickTarget(item, toISODate(new Date()));
      goTo(target.view);
      setRevealedId(target.revealedId);
      setArea(null);
      setSelectedId(item.id);
    },
    [goTo],
  );

  // O que a pessoa escolheu numa notificação.
  useEffect(() => {
    const un = listen<{ action: string; item: string | null }>("notice", async ({ payload }) => {
      const item = (await loadItems()).find((i) => i.id === payload.item && i.status === "open");
      if (payload.action === "open") return item ? showItem(item) : goTo("today");
      const change = { done: actions.toggleDone, snooze: actions.snooze, tomorrow: actions.deferToTomorrow }[payload.action];
      if (!item || !change) return;
      const label = await persist(change(item));
      if (label !== null) showToast(label);
    });
    return () => {
      un.then((f) => f());
    };
  }, [goTo, showItem, persist, showToast]);

  // O que a pessoa confirmou de um pedido à IA, na barra.
  useEffect(() => {
    const un = listen<{ changes: Change[]; raw: string }>("agent:apply", async ({ payload }) => {
      const all = await loadItems();
      const label = await persist(actions.applyChanges(all, payload.changes, payload.raw));
      if (label === null) return;
      showToast(label);
      const focus = payload.changes.find((c) => c.focus);
      const item = focus && all.find((i) => i.id === focus.id && i.status === "open");
      if (item) setFocused(item);
    });
    return () => {
      un.then((f) => f());
    };
  }, [persist, showToast]);

  useEffect(() => {
    // Se a janela recarregou no meio de um foco, os avisos não ficam presos.
    void invoke("set_focusing", { active: false });
  }, []);

  const openPlan = useCallback(() => {
    goTo("today");
    setPlanning(true);
  }, [goTo]);

  const startDay = async (plan: DayPlan) => {
    if (plan.placed.length) {
      const label = await persist(actions.startDay(plan.placed));
      if (label === null) return;
      showToast(label);
    }
    setPlanning(false);
  };

  const finishFocus = async () => {
    const label = await persist(actions.toggleDone(focused!));
    if (label === null) return false;
    showToast(label);
    return true;
  };

  const keepDuration = async (min: number) => {
    const done = items.find((i) => i.id === focused!.id);
    const label = done && (await persist(actions.setDuration(min)(done)));
    if (label) showToast(label);
  };

  const doUndo = useCallback(async () => {
    const label = await persist(actions.undo().then((l) => ({ l })));
    if (label === null) return;
    showToast(label.l ? `Desfeito: ${label.l.toLowerCase()}` : "Nada pra desfazer", false);
  }, [persist, showToast]);

  const undoFocus = useCallback(() => {
    void doUndo();
    setFocused(null);
  }, [doUndo]);

  const capture = useCallback(() => invoke("show_capture"), []);

  const copy = useCallback(
    async (list: Item[], when = false) => {
      if (!list.length) return;
      try {
        await writeText(copyText(list, toISODate(new Date()), when));
        showToast(list.length === 1 ? `Copiado: “${list[0]!.title}”` : `Copiados ${list.length} itens`, false);
      } catch {
        showToast("Não foi possível copiar.", false);
      }
    },
    [showToast],
  );

  /** Abre o menu do item; pelo teclado, sobre a linha selecionada. */
  const openMenu = useCallback((item: Item, at?: { x: number; y: number }, open?: string) => {
    const row = document.querySelector<HTMLElement>('.r[aria-selected="true"] .ti');
    const r = row?.getBoundingClientRect();
    setSelectedId(item.id);
    setMenu({
      item,
      at: at ?? { x: r ? r.left : 200, y: r ? r.bottom + 4 : 200 },
      selection: window.getSelection()?.toString() ?? "",
      open,
    });
  }, []);

  const modal = paletteOpen || settingsOpen || editingId !== null || menu !== null;

  // A tecla anterior, para `H` e `P` não dispararem junto com `G H` e `G P`.
  const keyBefore = useRef({ key: "", at: 0 });
  useEffect(() => {
    let last = { key: "", at: 0 };
    const track = (e: KeyboardEvent) => {
      keyBefore.current = last;
      last = { key: e.key.toLowerCase(), at: e.timeStamp };
    };
    window.addEventListener("keydown", track, true);
    return () => window.removeEventListener("keydown", track, true);
  }, []);

  useEffect(() => {
    const guard = (fn: () => void) => (e: KeyboardEvent) => {
      if (modal) return;
      e.preventDefault();
      fn();
    };
    /** Só a tecla sozinha: depois de um `G`, ela é parte da sequência. */
    const solo = (fn: () => void) => (e: KeyboardEvent) => {
      const before = keyBefore.current;
      if (before.key === "g" && e.timeStamp - before.at < 1000) return;
      guard(fn)(e);
    };
    const field = (open: string) => guard(() => selected && openMenu(selected, undefined, open));
    const choose = (n: number) => choices[n] && act(actions.decide(choices[n]));
    if (focused) return; // o modo foco tem os próprios atalhos
    return tinykeys(window, {
      j: guard(() => move(1)),
      ArrowDown: guard(() => move(1)),
      k: guard(() => move(-1)),
      ArrowUp: guard(() => move(-1)),
      x: guard(() => act(actions.toggleDone)),
      d: guard(() => act(actions.deferToTomorrow)),
      t: guard(() => act(actions.bringToToday)),
      e: guard(() => selected && setEditingId(selected.id)),
      f: guard(() => selected?.status === "open" && setFocused(selected)),
      // Enter no CTA do vazio, no cabeçalho e em Planejar é do botão; nos demais focos (ex.: barra lateral) age no item.
      Enter: (e) => {
        if (e.target instanceof HTMLElement && e.target.closest(".empty-action, .mh, .plan, .acts, .decide, .timeline, .week-tip")) return;
        guard(() => (view === "inbox" ? choose(0) : selected && setEditingId(selected.id)))(e);
      },
      "1": guard(() => choose(0)),
      "2": guard(() => choose(1)),
      "3": guard(() => choose(2)),
      "4": guard(() => choose(3)),
      Backspace: guard(() => view === "inbox" && act(actions.discard)),
      Delete: guard(() => act(actions.discard)),
      "g h": guard(() => goTo("today")),
      "g i": guard(() => goTo("inbox")),
      "g p": guard(() => goTo("upcoming")),
      "g n": guard(() => goTo("notes")),
      p: solo(openPlan),
      h: solo(() => selected && openMenu(selected, undefined, "time")),
      o: field("day"),
      a: field("area"),
      u: field("duration"),
      y: field("type"),
      Escape: guard(() => setPlanning(false)),
      // Dentro do app, N duas vezes abre a captura.
      "n n": guard(capture),
      "$mod+z": guard(doUndo),
      // Com texto marcado com o mouse, o Ctrl+C é o do sistema; sem nada marcado, copia o item.
      "$mod+c": (e) => {
        if (modal || !selected || window.getSelection()?.toString()) return;
        e.preventDefault();
        void copy([selected]);
      },
      "$mod+Shift+c": guard(() => selected && copy([selected], true)),
      "Shift+F10": guard(() => selected && openMenu(selected)),
      ContextMenu: guard(() => selected && openMenu(selected)),
      "$mod+,": guard(() => setSettingsOpen(true)),
      "$mod+k": (e) => {
        e.preventDefault();
        setSettingsOpen(false);
        setPaletteOpen((o) => !o);
      },
    });
  }, [modal, focused, move, act, selected, choices, view, goTo, openPlan, capture, doUndo, copy, openMenu]);

  const paletteActions: PaletteAction[] = [
    { id: "capture", label: "Capturar", icon: "plus", keys: "N N", group: "Geral", run: capture },
    { id: "undo", label: "Desfazer", icon: "undo", keys: "Ctrl Z", group: "Geral", run: doUndo },
    { id: "plan", label: "Planejar o dia", icon: "cal", keys: "P", group: "Geral", run: openPlan },
    ...viewActions(goTo),
    ...(selected
      ? ([
          ...choices.map((c, n) => ({ id: `choice${n}`, label: c.label, icon: "corner", keys: String(n + 1), run: () => act(actions.decide(c)) })),
          ...(selected.status === "open"
            ? [{ id: "focus", label: "Focar", icon: "focus", keys: "F", run: () => setFocused(selected) }]
            : []),
          { id: "done", label: selected.status === "done" ? "Reabrir" : "Concluir", icon: "check", keys: "X", run: () => act(actions.toggleDone) },
          { id: "defer", label: "Adiar pra amanhã", icon: "next", keys: "D", run: () => act(actions.deferToTomorrow) },
          { id: "today", label: "Trazer pra hoje", icon: "sun", keys: "T", run: () => act(actions.bringToToday) },
          { id: "edit", label: "Editar", icon: "note", keys: "E", run: () => setEditingId(selected.id) },
          { id: "time", label: "Mudar a hora", icon: "focus", keys: "H", run: () => openMenu(selected, undefined, "time") },
          { id: "day", label: "Mover para outro dia", icon: "cal", keys: "O", run: () => openMenu(selected, undefined, "day") },
          { id: "area", label: "Mudar a área", icon: "corner", keys: "A", run: () => openMenu(selected, undefined, "area") },
          { id: "duration", label: "Mudar a duração", icon: "focus", keys: "U", run: () => openMenu(selected, undefined, "duration") },
          { id: "type", label: "Mudar o tipo", icon: "note", keys: "Y", run: () => openMenu(selected, undefined, "type") },
          { id: "copy", label: "Copiar", icon: "copy", keys: "Ctrl C", run: () => copy([selected]) },
          { id: "copy-when", label: "Copiar com data e hora", icon: "copy", keys: "Ctrl Shift C", run: () => copy([selected], true) },
          { id: "menu", label: "Menu do item", icon: "more", keys: "Shift F10", run: () => openMenu(selected) },
          { id: "discard", label: selected.inInbox ? "Descartar" : "Excluir", icon: "trash", keys: selected.inInbox ? "⌫" : "Del", run: () => act(actions.discard) },
        ] as const).map((a) => ({ ...a, group: "Item" }) as PaletteAction)
      : []),
    { id: "settings", label: "Ajustes", icon: "cog", keys: "Ctrl ,", group: "Ajustes", run: () => setSettingsOpen(true) },
  ];

  const shortcutKeys = (shortcut?.accelerator ?? "Ctrl+Alt+N").replace(/\+/g, " + ");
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
    onRename: (text: string, parse: boolean) => {
      setEditingId(null);
      const change = parse ? actions.edit(item, editPatch(item, text, new Date())) : actions.rename(item, text);
      persist(change).then((label) => label !== null && showToast(label));
    },
    onEdit: () => setEditingId(item.id),
    onCancelEdit: () => setEditingId(null),
    onMenu: (at: { x: number; y: number }) => openMenu(item, at),
    decide:
      view === "inbox" && selected?.id === item.id
        ? {
            choices,
            onChoose: (choice: Suggestion) => act(actions.decide(choice)),
            onDay: (date: string) => act(actions.decide({ date, time: timeOn(item, date, now) })),
          }
        : undefined,
  });

  /** Uma mudança que deixa o item onde está: a seleção não pula. */
  const change = (fn: (i: Item) => Promise<string>, item: Item) =>
    persist(fn(item)).then((label) => label !== null && showToast(label));

  /** O próximo horário livre de hoje, para o item de hoje ou sem dia. */
  const nextFree = (item: Item) => {
    if (item.date && item.date !== today) return [];
    const slot = freeSlots(items.filter((i) => i.id !== item.id), now)[0];
    return slot ? [toHHMM(slot.start)] : [];
  };

  const menuEntries = (item: Item, selection: string): MenuEntry[] => [
    { id: "copy", label: "Copiar", keys: "Ctrl C", run: () => (selection ? writeText(selection) : copy([item])) },
    { id: "copy-when", label: "Copiar com data e hora", keys: "Ctrl Shift C", run: () => copy([item], true) },
    { id: "edit", label: "Editar", keys: "E", run: () => setEditingId(item.id) },
    {
      id: "time",
      label: "Hora",
      keys: "H",
      input: {
        placeholder: "15h, 9:30…",
        parse: (text) => {
          const time = parseTime(text, new Date());
          return time ? () => change(actions.setTime(time), item) : null;
        },
      },
      sub: [
        ...nextFree(item).map((time) => ({ id: "free", label: `Próximo horário livre · ${time}`, run: () => change(actions.setTime(time), item) })),
        ...(item.time ? [{ id: "none", label: "Sem hora", run: () => change(actions.setTime(null), item) }] : []),
      ],
    },
    {
      id: "day",
      label: "Outro dia",
      keys: "O",
      sub: [
        ...(item.date === today ? [] : [{ id: today, label: "Hoje", run: () => act(actions.bringToToday, item) }]),
        ...nextDays(now).map((date) => ({
          id: date,
          label: dayHeading(date, today),
          current: item.date === date,
          run: () => act(actions.deferTo(date), item),
        })),
      ],
    },
    {
      id: "area",
      label: "Área",
      keys: "A",
      sub: [...AREAS, null].map((a) => ({
        id: a ?? "none",
        label: a ? a[0]!.toUpperCase() + a.slice(1) : "Sem área",
        current: item.area === a,
        run: () => change(actions.setArea(a), item),
      })),
    },
    {
      id: "duration",
      label: "Duração",
      keys: "U",
      input: {
        placeholder: "40 min, 1h30…",
        parse: (text) => {
          const min = parseDuration(text);
          return min ? () => change(actions.changeDuration(min), item) : null;
        },
      },
      sub: [15, 30, 45, 60, 90, 120, 180].map((min) => ({
        id: String(min),
        label: formatDuration(min),
        current: item.durationMin === min,
        run: () => change(actions.changeDuration(min), item),
      })),
    },
    {
      id: "type",
      label: "Tipo",
      keys: "Y",
      sub: ITEM_TYPES.map((type) => ({
        id: type,
        label: TYPE_LABEL[type],
        current: item.type === type,
        run: () => act(actions.setType(type), item),
      })),
    },
    ...(item.status === "open" ? [{ id: "focus", label: "Focar", keys: "F", run: () => setFocused(item) }] : []),
    { id: "done", label: item.status === "done" ? "Reabrir" : "Concluir", keys: "X", run: () => act(actions.toggleDone, item) },
    { id: "discard", label: item.inInbox ? "Descartar" : "Excluir", keys: "Del", run: () => act(actions.discard, item) },
  ];

  const subtitle = { today: dayText(today, today), inbox: "incertos ou sem data", upcoming: "7 dias", notes: "ideias e anotações" }[view];
  const openPalette = () => {
    setSettingsOpen(false);
    setPaletteOpen(true);
  };
  const empty = !model.focus && model.sections.every((s) => s.items.length === 0);

  const notice = toast && (
    <div className="pill toast" role="status">
      {toast.undo && (
        <span className="ck">
          <Icon name="check" />
        </span>
      )}
      <span>
        {toast.msg}
        {toast.undo && <span className="m"> · Ctrl Z desfaz</span>}
      </span>
    </div>
  );

  if (focused) {
    return (
      <div className="win">
        <TitleBar />
        <FocusMode
          item={focused}
          next={agenda(items, now).find((i) => i.id !== focused.id && bounds(i)!.start > now)}
          onCapture={capture}
          onSpent={async (sec) => void (await persist(addSpent(focused.id, sec)))}
          onDone={finishFocus}
          onDuration={keepDuration}
          onUndo={undoFocus}
          onClose={() => setFocused(null)}
        />
        {notice}
      </div>
    );
  }

  return (
    <div className="win">
      <TitleBar />
      <div className="app">
        <Sidebar
          view={view}
          area={area}
          inboxCount={inbox}
          onView={goTo}
          onArea={(nextArea) => {
            if (nextArea !== area) setRevealedId(undefined);
            setPlanning(false);
            setArea(nextArea);
          }}
          onPalette={openPalette}
          onSettings={() => setSettingsOpen(true)}
        />
        <main className="main">
          {shortcutProblem && (
            <div className="banner" role="alert">
              {!shortcut.registered ? (
                <>
                  O atalho <span className="mono">{shortcut.accelerator}</span> não pôde ser registrado
                  {shortcut.error ? ` (${shortcut.error})` : ""}. Troque em Ajustes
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
          {planning ? (
            <Plan items={items} now={now} onStart={startDay} onClose={() => setPlanning(false)} />
          ) : (
            <>
              <header className="mh">
                <h1>{TITLES[view]}</h1>
                <span className="sub">{[subtitle, area].filter(Boolean).join(" · ")}</span>
                {view === "today" && (
                  <button className="ghost" onClick={openPlan}>
                    Planejar o dia <span className="k">P</span>
                  </button>
                )}
              </header>
              <div className="day">
                {view === "upcoming" && !empty ? (
                  <Week
                    sections={model.sections}
                    items={items}
                    now={now}
                    today={today}
                    renderItem={(item) => <ItemRow key={item.id} {...rowProps(item)} />}
                  />
                ) : (
                  /* Vazio não é lista: sem listbox, o CTA não fica dentro de um papel que só aceita opções. */
                  <div className="list" role={empty ? undefined : "listbox"} aria-label={empty ? undefined : TITLES[view]}>
                    {model.focus && (
                      <section>
                        <div className="gl">{model.focus.kind === "current" ? "Agora" : "Próximo"}</div>
                        <ItemRow {...rowProps(model.focus.item)} focus={model.focus} />
                      </section>
                    )}
                    {model.sections.map((s) => {
                      if (!s.items.length) return null;
                      const isCollapsed = s.collapsible && collapsed.has(s.id);
                      return (
                        <section key={s.id}>
                          {s.title &&
                            (s.collapsible ? (
                              <button
                                className="gl click"
                                onClick={() =>
                                  setCollapsed((c) => {
                                    const n = new Set(c);
                                    n.has(s.id) ? n.delete(s.id) : n.add(s.id);
                                    return n;
                                  })
                                }
                                aria-expanded={!isCollapsed}
                              >
                                {isCollapsed ? "▸" : "▾"} {s.items.length} {s.items.length === 1 ? "concluída" : "concluídas"}
                              </button>
                            ) : (
                              <div className="gl">{s.title}</div>
                            ))}
                          {!isCollapsed &&
                            s.items.map((item) => (
                              <ItemRow
                                key={item.id}
                                {...rowProps(item)}
                                behind={
                                  s.id === "behind"
                                    ? {
                                        onToday: () => act(actions.bringToToday, item),
                                        onDay: (date) => act(actions.deferTo(date), item),
                                        onDrop: () => act(actions.discard, item),
                                      }
                                    : undefined
                                }
                              />
                            ))}
                        </section>
                      );
                    })}
                    {empty && (
                      <div className="empty">
                        {view === "today" ? (
                          <>
                            Nada pra hoje.
                            <button className="ghost empty-action" onClick={capture}>
                              Capturar
                              <span className="k">N N</span>
                            </button>
                          </>
                        ) : (
                          EMPTY[view]
                        )}
                      </div>
                    )}
                  </div>
                )}
                {view === "today" && <Timeline items={items} now={now} onPlan={openPlan} />}
              </div>
              {tip && (
                <WeekTip
                  relief={tip}
                  items={items}
                  today={today}
                  onMove={() => act(actions.deferTo(tip.to), tip.item)}
                  onIgnore={() => setIgnoredDays((days) => new Set(days).add(tip.from))}
                />
              )}
            </>
          )}
          {paletteOpen && (
            <Palette
              actions={paletteActions}
              items={items.filter((i) => i.status === "open")}
              onClose={() => setPaletteOpen(false)}
              onPickItem={showItem}
            />
          )}
        </main>
      </div>
      <StatusBar shortcut={shortcutKeys} onCapture={capture} onPalette={openPalette} />

      {settingsOpen && <Settings status={shortcut} onClose={() => setSettingsOpen(false)} />}
      {menu && (
        <ItemMenu
          label={`Ações de “${menu.item.title}”`}
          entries={menuEntries(menu.item, menu.selection)}
          at={menu.at}
          open={menu.open}
          onClose={() => setMenu(null)}
        />
      )}
      {notice}
    </div>
  );
}
