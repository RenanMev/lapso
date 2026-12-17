import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { flushSync } from "react-dom";
import { tinykeys } from "tinykeys";
import { AREAS, ITEM_TYPES, TYPE_LABEL, formatDuration, hasDay, isCounted, toHHMM, toISODate, type Area, type Item } from "@lapso/core";
import * as actions from "../lib/actions";
import { NO_MARKS, extend, toggle } from "../lib/select";
import type { Change } from "../lib/agent";
import { processQueue } from "../lib/ai";
import { syncVoiceShortcut } from "../lib/audio";
import { copyText } from "../lib/copy";
import { editPatch, parseDuration, parseTime } from "../lib/edit";
import { addSpent, loadItems, onChanged } from "../lib/db";
import { suggestions, timeOn, type Suggestion } from "../lib/inbox";
import { agenda, freeSlots, type DayPlan } from "../lib/plan";
import { bounds, buildView, dayHeading, dayText, inboxCount, navigable, nextDays, pickTarget, type View } from "../lib/views";
import { bindings, keysOf } from "../lib/shortcuts";
import { relief } from "../lib/week";
import { FocusMode } from "./FocusMode";
import { Icon, type IconName } from "./Icon";
import { ItemMenu, type MenuEntry } from "./ItemMenu";
import { ItemRow } from "./ItemRow";
import { NotePanel } from "./NotePanel";
import { Palette, viewActions, type PaletteAction } from "./Palette";
import { Plan } from "./Plan";
import { Settings, type ShortcutStatus } from "./Settings";
import { Shortcuts } from "./Shortcuts";
import { SelectionBar } from "./SelectionBar";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { Timeline } from "./Timeline";
import { TitleBar } from "./TitleBar";
import { Week, WeekTip } from "./Week";
import { useDrag } from "./useDrag";

const TITLES: Record<View, string> = { today: "Hoje", inbox: "Inbox", upcoming: "Próximos", notes: "Notas" };
const AI_POLL_MS = 30_000;
/** Tempo para ler o aviso e clicar em Desfazer. Com o mouse em cima, ele espera. */
const TOAST_MS = 6000;

function useNow(intervalMs = 15_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** O que não vale para metas: elas não têm hora, e o dia delas é um prazo. */
const NOT_FOR_GOALS = ["defer", "today", "time", "day-before", "day-after", "duration"];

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
  const [marks, setMarks] = useState(NO_MARKS);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(["done"]));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** Em Notas, a nota selecionada está aberta ao lado. */
  const [noteOpen, setNoteOpen] = useState(false);
  const noteField = useRef<HTMLTextAreaElement>(null);
  /** Menu do item, aberto no clique direito ou pelo teclado. */
  const [menu, setMenu] = useState<{ items: Item[]; at: { x: number; y: number }; selection: string; open?: string } | null>(
    null,
  );
  const [ignoredDays, setIgnoredDays] = useState<ReadonlySet<string>>(new Set());
  /** `undo`: a ação entrou no histórico, então o Ctrl+Z tem o que desfazer. */
  const [toast, setToast] = useState<{ msg: string; undo: boolean } | null>(null);
  const [shortcut, setShortcut] = useState<ShortcutStatus | null>(null);
  const toastTimer = useRef<number>(undefined);
  const now = useNow();
  const today = toISODate(now);

  const revealed = useRef(revealedId);
  revealed.current = revealedId;
  const reload = useCallback(() => loadItems(revealed.current).then(setItems), []);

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

  const marked = useMemo(() => nav.filter((i) => marks.ids.has(i.id)), [nav, marks]);
  /** Com dois ou mais marcados, as ações valem para eles. */
  const grouped = marked.length > 1;
  const targets = useMemo(() => (grouped ? marked : selected ? [selected] : []), [grouped, marked, selected]);

  const choices = useMemo(
    () => (view === "inbox" && selected && !grouped ? suggestions(selected, items, now) : []),
    [view, selected, grouped, items, now],
  );

  const tip = useMemo(
    () => (view === "upcoming" ? relief(items, now, ignoredDays) : null),
    [view, items, now, ignoredDays],
  );

  const inbox = useMemo(() => inboxCount(area ? items.filter((i) => i.area === area) : items), [items, area]);

  const hideToastLater = useCallback(() => {
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  const showToast = useCallback(
    (msg: string, undo = true) => {
      setToast({ msg, undo });
      hideToastLater();
    },
    [hideToastLater],
  );

  /** `delta` infinito vai ao topo ou ao fim da lista. Com `extending`, marca o que está no caminho. */
  const move = useCallback(
    (delta: number, extending = false) => {
      if (!nav.length) return;
      const idx = selected ? nav.indexOf(selected) : -1;
      const next = nav[Math.max(0, Math.min(nav.length - 1, idx + delta))] ?? (delta < 0 ? nav[0]! : nav.at(-1)!);
      const from = selected ?? next;
      setMarks((m) => (extending ? extend(nav.map((i) => i.id), m, from.id, next.id) : { ...m, anchor: null }));
      setSelectedId(next.id);
    },
    [nav, selected],
  );

  const { drag, start: startDrag, ghost } = useDrag((list, over) => {
    const item = list[0]!;
    if (over.day) void change(actions.moveToDay(over.day), list.filter((i) => i.date !== over.day));
    else if (over.time && (item.time !== over.time || item.date !== today)) void change(actions.moveToTime(over.time), [item]);
    else return;
    setSelectedId(item.id);
  });

  const click = (item: Item, e: React.MouseEvent) => {
    setSelectedId(item.id);
    if (view === "notes" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !(e.target as Element).closest("button, input")) setNoteOpen(true);
    if (e.shiftKey && selected) setMarks((m) => extend(nav.map((i) => i.id), m, selected.id, item.id));
    else if (e.ctrlKey || e.metaKey) setMarks((m) => toggle(m, item.id));
    else {
      // Num item já marcado, espera soltar: pode ser o começo de um arraste da seleção.
      const group = grouped && marks.ids.has(item.id);
      const clear = () => setMarks(NO_MARKS);
      if (!group) clear();
      const row = e.currentTarget;
      const home = view === "upcoming" ? row : row.closest(".list");
      const draggable = item.status === "open" && (view === "upcoming" || (view === "today" && hasDay(item)));
      if (draggable && home && !(e.target as Element).closest("button, input")) {
        startDrag(e, group && view === "upcoming" ? marked : [item], { home, onTap: group ? clear : undefined });
      } else if (group) clear();
    }
  };

  const markSection = useCallback(() => {
    const section = selected && model.sections.find((s) => s.items.includes(selected));
    const list = section?.items ?? (selected ? [selected] : []);
    setMarks((m) => ({ ids: new Set([...m.ids, ...list.map((i) => i.id)]), anchor: null }));
  }, [selected, model]);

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
          setMarks(NO_MARKS);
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

  /** Depois de uma ação que tira os itens da lista, a seleção vai pro vizinho que sobrou. */
  const act = useCallback(
    async (fn: (i: Item[]) => Promise<string>, list = targets) => {
      if (!list.length) return;
      const last = nav.indexOf(list.at(-1)!);
      const stays = (i: Item) => !list.includes(i);
      const neighbor = nav.slice(last + 1).find(stays) ?? nav.slice(0, Math.max(0, last)).reverse().find(stays);
      const label = await persist(fn(list));
      if (label === null) return;
      setMarks(NO_MARKS);
      // Pela busca, o item pode nem estar nesta tela: aí a seleção fica onde está.
      if (neighbor && last >= 0) setSelectedId(neighbor.id);
      showToast(label);
    },
    [targets, nav, persist, showToast],
  );

  /** As metas ficam de fora do que adia ou marca hora: o dia delas é um prazo. */
  const dated = useMemo(() => targets.filter((i) => i.type !== "goal"), [targets]);

  /** Soma 1 na meta, sem tirar a seleção dela. */
  const advance = useCallback(
    async (list: Item[]) => {
      if (!list.some((i) => i.status === "open" && isCounted(i))) return;
      const label = await persist(actions.advance(list).then((l) => ({ l })));
      if (label) showToast(label.l ?? "Essa meta já chegou lá.", label.l !== null);
    },
    [persist, showToast],
  );

  /** Passa para o dia ao lado. Em Próximos, a seleção segue o item enquanto ele está na tela. */
  const shiftDay = useCallback(
    async (delta: 1 | -1) => {
      const list = dated.filter((i) => actions.dayBeside(i, delta));
      if (!list.length) return dated.length ? showToast("Não dá para passar para antes de hoje.", false) : undefined;
      const days = nextDays(new Date());
      if (view !== "upcoming" || !list.every((i) => days.includes(actions.dayBeside(i, delta)!))) return act(actions.shiftDay(delta), list);
      setSelectedId(selected!.id);
      const label = await persist(actions.shiftDay(delta)(list));
      if (label !== null) showToast(label);
    },
    [dated, selected, view, act, persist, showToast],
  );

  const goTo = useCallback((v: View) => {
    setView(v);
    setPlanning(false);
    setRevealedId(undefined);
    setSelectedId(null);
    setMarks(NO_MARKS);
    setEditingId(null);
    setNoteOpen(false);
  }, []);

  const showItem = useCallback(
    (item: Item) => {
      const target = pickTarget(item, toISODate(new Date()));
      goTo(target.view);
      setRevealedId(target.revealedId);
      setArea(null);
      setSelectedId(item.id);
      setNoteOpen(target.view === "notes");
      if (item.status === "done") {
        // Um concluído antigo não está na memória, e a seção dele começa fechada.
        setItems((list) => (list.some((i) => i.id === item.id) ? list : [...list, item]));
        setCollapsed((c) => new Set([...c].filter((id) => id !== "done")));
      }
    },
    [goTo],
  );

  // O que a pessoa escolheu numa notificação ou no painel da bandeja.
  useEffect(() => {
    const un = listen<{ action: string; item: string | null }>("notice", async ({ payload }) => {
      // Os Ajustes cobrem a janela: o que a pessoa pediu para ver fica atrás deles.
      if (payload.action === "inbox" || payload.action === "open") setSettingsOpen(false);
      if (payload.action === "inbox") {
        setArea(null);
        return goTo("inbox");
      }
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
    // Uma sessão de foco avança a meta; concluir de vez é com o X.
    const goal = items.find((i) => i.id === focused!.id && isCounted(i));
    const result = await persist((goal ? actions.advance(goal) : actions.toggleDone(focused!)).then((label) => ({ label })));
    if (!result) return false;
    if (result.label === null) {
      showToast("Essa meta já chegou lá.", false);
      setFocused(null);
      return false;
    }
    showToast(result.label);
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

  const doRedo = useCallback(async () => {
    const label = await persist(actions.redo().then((l) => ({ l })));
    if (label === null) return;
    showToast(label.l ? `Refeito: ${label.l.toLowerCase()}` : "Nada pra refazer", false);
  }, [persist, showToast]);

  /** Abre a nota ao lado, já com o cursor no texto. */
  const openNote = useCallback((note: Item) => {
    flushSync(() => {
      setMarks(NO_MARKS);
      setSelectedId(note.id);
      setNoteOpen(true);
    });
    const field = noteField.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const saveNote = (id: string) => async (body: string, before?: string | null) =>
    (await persist(actions.writeNote(id, body, before).then(() => true))) ?? false;

  const filterArea = useCallback(
    (next: Area | null) => {
      if (next !== area) setRevealedId(undefined);
      setMarks(NO_MARKS);
      setPlanning(false);
      setArea(next);
    },
    [area],
  );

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

  /** Abre o menu do item ou da seleção; pelo teclado, sobre a linha atual. */
  const openMenu = useCallback((items: Item[], at?: { x: number; y: number }, open?: string) => {
    if (!items.length) return;
    const row = document.querySelector<HTMLElement>(".r.sel .ti");
    const r = row?.getBoundingClientRect();
    setMenu({
      items,
      at: at ?? { x: r ? r.left : 200, y: r ? r.bottom + 4 : 200 },
      selection: window.getSelection()?.toString() ?? "",
      open,
    });
  }, []);

  const modal = paletteOpen || settingsOpen || shortcutsOpen || editingId !== null || menu !== null;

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
    const field = (open: string) => guard(() => openMenu(targets, undefined, open));
    const choose = (n: number) => choices[n] && act(actions.decide(choices[n]));
    if (focused) return; // o modo foco tem os próprios atalhos
    return tinykeys(
      window,
      bindings({
        down: guard(() => move(1)),
        up: guard(() => move(-1)),
        top: guard(() => move(-Infinity)),
        bottom: guard(() => move(Infinity)),
        "extend-down": guard(() => move(1, true)),
        "extend-up": guard(() => move(-1, true)),
        // Num botão que recebeu o foco pelo teclado, o Espaço é dele.
        mark: (e) => {
          if (e.target instanceof HTMLElement && e.target.closest("button:focus-visible")) return;
          guard(() => selected && setMarks((m) => toggle(m, selected.id)))(e);
        },
        "mark-all": guard(markSection),
        done: guard(() => act(actions.toggleDone)),
        advance: guard(() => advance(targets)),
        defer: guard(() => act(actions.deferToTomorrow, dated)),
        today: guard(() => act(actions.bringToToday, dated)),
        edit: guard(() => selected && setEditingId(selected.id)),
        focus: guard(() => selected?.status === "open" && setFocused(selected)),
        // Enter no CTA do vazio, no cabeçalho e em Planejar é do botão; nos demais focos (ex.: barra lateral) age no item.
        enter: (e) => {
          if (e.target instanceof HTMLElement && e.target.closest(".empty-action, .mh, .plan, .acts, .decide, .timeline, .week-tip, .selbar")) return;
          guard(() => (view === "inbox" ? choose(0) : selected && (view === "notes" ? openNote(selected) : setEditingId(selected.id))))(e);
        },
        choose: (e) => guard(() => choose(Number(e.key) - 1))(e),
        drop: guard(() => view === "inbox" && act(actions.discard)),
        discard: guard(() => act(actions.discard)),
        "go-today": guard(() => goTo("today")),
        "go-inbox": guard(() => goTo("inbox")),
        "go-upcoming": guard(() => goTo("upcoming")),
        "go-notes": guard(() => goTo("notes")),
        "area-1": guard(() => filterArea(AREAS[0])),
        "area-2": guard(() => filterArea(AREAS[1])),
        "area-3": guard(() => filterArea(AREAS[2])),
        plan: solo(openPlan),
        time: solo(() => openMenu(targets, undefined, "time")),
        day: field("day"),
        "day-before": guard(() => shiftDay(-1)),
        "day-after": guard(() => shiftDay(1)),
        area: field("area"),
        duration: field("duration"),
        type: field("type"),
        escape: guard(() => (planning ? setPlanning(false) : marks.ids.size ? setMarks(NO_MARKS) : noteOpen ? setNoteOpen(false) : filterArea(null))),
        capture: guard(capture),
        undo: guard(doUndo),
        redo: guard(doRedo),
        // Com texto marcado com o mouse, o Ctrl+C é o do sistema; sem nada marcado, copia o item.
        copy: (e) => {
          if (modal || !targets.length || window.getSelection()?.toString()) return;
          e.preventDefault();
          void copy(targets);
        },
        "copy-when": guard(() => copy(targets, true)),
        menu: guard(() => openMenu(targets)),
        settings: guard(() => setSettingsOpen(true)),
        shortcuts: guard(() => setShortcutsOpen(true)),
        palette: (e) => {
          if (shortcutsOpen) return;
          e.preventDefault();
          setSettingsOpen(false);
          setPaletteOpen((o) => !o);
        },
      }),
    );
  }, [modal, focused, move, act, advance, shiftDay, selected, targets, dated, marks, markSection, choices, view, goTo, openPlan, capture, doUndo, doRedo, copy, openMenu, planning, filterArea, shortcutsOpen, noteOpen, openNote]);

  const item = (id: string, label: string, icon: IconName, run: () => void, keys = keysOf(id)): PaletteAction => ({
    id,
    label,
    icon,
    keys,
    group: "Item",
    run,
  });

  const paletteActions: PaletteAction[] = [
    { id: "capture", label: "Capturar", icon: "plus", keys: keysOf("capture"), group: "Geral", run: capture },
    { id: "undo", label: "Desfazer", icon: "undo", keys: keysOf("undo"), group: "Geral", run: doUndo },
    { id: "redo", label: "Refazer", icon: "redo", keys: keysOf("redo"), group: "Geral", run: doRedo },
    { id: "plan", label: "Planejar o dia", icon: "cal", keys: keysOf("plan"), group: "Geral", run: openPlan },
    { id: "shortcuts", label: "Atalhos", icon: "keyboard", keys: keysOf("shortcuts"), group: "Geral", run: () => setShortcutsOpen(true) },
    ...viewActions(goTo),
    ...(selected
      ? [
          ...choices.map((c, n) => item(`choice${n}`, c.label, "corner", () => act(actions.decide(c)), String(n + 1))),
          ...(selected.status === "open" ? [item("focus", "Focar", "focus", () => setFocused(selected))] : []),
          item("done", targets.every((i) => i.status === "done") ? "Reabrir" : "Concluir", "check", () => act(actions.toggleDone)),
          ...(targets.some(isCounted) ? [item("advance", "Avançar a meta", "check", () => advance(targets))] : []),
          item("defer", "Adiar pra amanhã", "next", () => act(actions.deferToTomorrow, dated)),
          item("today", "Trazer pra hoje", "sun", () => act(actions.bringToToday, dated)),
          ...(view === "notes" ? [item("note-open", "Abrir a nota", "note", () => openNote(selected))] : []),
          item("edit", "Editar", "note", () => setEditingId(selected.id)),
          item("time", "Mudar a hora", "focus", () => openMenu(targets, undefined, "time")),
          item("day", "Mover para outro dia", "cal", () => openMenu(targets, undefined, "day")),
          item("day-before", "Passar para o dia anterior", "cal", () => shiftDay(-1)),
          item("day-after", "Passar para o dia seguinte", "cal", () => shiftDay(1)),
          item("area", "Mudar a área", "corner", () => openMenu(targets, undefined, "area")),
          item("duration", "Mudar a duração", "focus", () => openMenu(targets, undefined, "duration")),
          item("type", "Mudar o tipo", "note", () => openMenu(targets, undefined, "type")),
          item("copy", "Copiar", "copy", () => copy(targets)),
          item("copy-when", "Copiar com data e hora", "copy", () => copy(targets, true)),
          item("menu", "Menu do item", "more", () => openMenu(targets)),
          item("mark", "Marcar ou desmarcar", "check", () => setMarks((m) => toggle(m, selected.id))),
          item("mark-all", "Selecionar todos da seção", "check", markSection),
          item("discard", selected.inInbox ? "Descartar" : "Excluir", "trash", () => act(actions.discard), keysOf(selected.inInbox ? "drop" : "discard")),
        ]
      : []),
    { id: "settings", label: "Ajustes", icon: "cog", keys: keysOf("settings"), group: "Ajustes", run: () => setSettingsOpen(true) },
  ];

  const shortcutKeys = (shortcut?.accelerator ?? "Ctrl+Alt+N").replace(/\+/g, " + ");
  const shortcutProblem = shortcut && (!shortcut.registered || shortcut.wayland);

  const rowProps = (item: Item) => ({
    item,
    view,
    now,
    today,
    selected: selected?.id === item.id,
    marked: marks.ids.has(item.id),
    grouped,
    dragged: !!drag?.items.some((i) => i.id === item.id),
    editing: editingId === item.id,
    onSelect: (e: React.MouseEvent) => click(item, e),
    onToggle: () => item.status === "open" && isCounted(item) ? advance([item]) : persist(actions.toggleDone(item)).then((label) => label !== null && showToast(label)),
    onRename: (text: string, parse: boolean) => {
      setEditingId(null);
      const change = parse ? actions.edit(item, editPatch(item, text, new Date())) : actions.rename(item, text);
      persist(change).then((label) => label !== null && showToast(label));
    },
    onEdit: () => setEditingId(item.id),
    onCancelEdit: () => setEditingId(null),
    onMenu: (at: { x: number; y: number }) => {
      setSelectedId(item.id);
      if (grouped && marks.ids.has(item.id)) return openMenu(marked, at);
      setMarks(NO_MARKS);
      openMenu([item], at);
    },
    decide:
      view === "inbox" && !grouped && selected?.id === item.id
        ? {
            choices,
            onChoose: (choice: Suggestion) => act(actions.decide(choice)),
            onDay: (date: string) => act(actions.decide({ date, time: timeOn(item, date, now) })),
          }
        : undefined,
  });

  /** Uma mudança que deixa os itens onde estão: a seleção não pula. */
  const change = (fn: (i: Item[]) => Promise<string>, list: Item[]) =>
    persist(fn(list)).then((label) => label !== null && showToast(label));

  /** O próximo horário livre de hoje, para o item de hoje ou sem dia. */
  const nextFree = (item: Item | null) => {
    if (!item) return [];
    if (item.date && item.date !== today) return [];
    const slot = freeSlots(items.filter((i) => i.id !== item.id), now)[0];
    return slot ? [toHHMM(slot.start)] : [];
  };

  /** Pela busca, o item é mostrado antes de editar. */
  const editItem = (item: Item) => {
    if (paletteOpen) {
      setPaletteOpen(false);
      showItem(item);
    }
    setEditingId(item.id);
  };

  const showNote = (note: Item) => {
    if (paletteOpen) {
      setPaletteOpen(false);
      showItem(note);
    }
    openNote(note);
  };

  const menuEntries = (list: Item[], selection: string): MenuEntry[] => {
    /** O item, quando é um só: editar e focar não valem para vários. */
    const item = list.length === 1 ? list[0]! : null;
    const all = (test: (i: Item) => boolean) => list.every(test);
    const goals = all((i) => i.type === "goal");
    /** Numa seleção misturada, dia, hora e duração deixam as metas como estão. */
    const movable = goals ? list : list.filter((i) => i.type !== "goal");
    const entries: MenuEntry[] = [
      { id: "copy", label: "Copiar", keys: keysOf("copy"), run: () => (selection ? writeText(selection) : copy(list)) },
      { id: "copy-when", label: "Copiar com data e hora", keys: keysOf("copy-when"), run: () => copy(list, true) },
      ...(item && pickTarget(item, today).view === "notes" ? [{ id: "note-open", label: "Abrir a nota", keys: keysOf("note-open"), run: () => showNote(item) }] : []),
      ...(item ? [{ id: "edit", label: "Editar", keys: "E", run: () => editItem(item) }] : []),
      ...(item?.status === "open" && isCounted(item)
        ? [
            { id: "advance", label: "Avançar a meta", keys: keysOf("advance"), run: () => advance([item]) },
            {
              id: "progress",
              label: "Progresso",
              sub: [],
              input: {
                placeholder: `quantos de ${item.target}…`,
                parse: (text: string) => (/^\d{1,9}$/.test(text.trim()) ? () => change(actions.setProgress(() => Number(text)), [item]) : null),
              },
            },
          ]
        : []),
      {
        id: "time",
        label: "Hora",
        keys: keysOf("time"),
        input: {
          placeholder: "15h, 9:30…",
          parse: (text) => {
            const time = parseTime(text, new Date());
            return time ? () => change(actions.setTime(time), movable) : null;
          },
        },
        sub: [
          ...nextFree(item).map((time) => ({ id: "free", label: `Próximo horário livre · ${time}`, run: () => change(actions.setTime(time), movable) })),
          ...(movable.some((i) => i.time) ? [{ id: "none", label: "Sem hora", run: () => change(actions.setTime(null), movable) }] : []),
        ],
      },
      {
        id: "day",
        label: goals ? "Prazo" : "Outro dia",
        keys: keysOf("day"),
        sub: [
          ...(movable.every((i) => i.date === today) ? [] : [{ id: today, label: "Hoje", run: () => act(actions.bringToToday, movable) }]),
          ...nextDays(now).map((date) => ({
            id: date,
            label: dayHeading(date, today),
            current: movable.every((i) => i.date === date),
            run: () => act(actions.deferTo(date), movable),
          })),
        ],
      },
      {
        id: "area",
        label: "Área",
        keys: keysOf("area"),
        sub: [...AREAS, null].map((a) => ({
          id: a ?? "none",
          label: a ? a[0]!.toUpperCase() + a.slice(1) : "Sem área",
          current: all((i) => i.area === a),
          run: () => change(actions.setArea(a), list),
        })),
      },
      {
        id: "duration",
        label: "Duração",
        keys: keysOf("duration"),
        input: {
          placeholder: "40 min, 1h30…",
          parse: (text) => {
            const min = parseDuration(text);
            return min ? () => change(actions.changeDuration(min), movable) : null;
          },
        },
        sub: [15, 30, 45, 60, 90, 120, 180].map((min) => ({
          id: String(min),
          label: formatDuration(min),
          current: movable.every((i) => i.durationMin === min),
          run: () => change(actions.changeDuration(min), movable),
        })),
      },
      {
        id: "type",
        label: "Tipo",
        keys: keysOf("type"),
        sub: ITEM_TYPES.map((type) => ({
          id: type,
          label: TYPE_LABEL[type],
          current: all((i) => i.type === type),
          run: () => act(actions.setType(type), list),
        })),
      },
      ...(item?.status === "open" ? [{ id: "focus", label: "Focar", keys: keysOf("focus"), run: () => (setPaletteOpen(false), setFocused(item)) }] : []),
      { id: "done", label: all((i) => i.status !== "open") ? "Reabrir" : "Concluir", keys: keysOf("done"), run: () => act(actions.toggleDone, list) },
      { id: "discard", label: all((i) => i.inInbox) ? "Descartar" : "Excluir", keys: keysOf(all((i) => i.inInbox) ? "drop" : "discard"), run: () => act(actions.discard, list) },
    ];
    // Do que foi descartado, só dá para copiar ou trazer de volta.
    if (all((i) => i.status === "discarded")) return entries.filter((e) => ["copy", "copy-when", "done"].includes(e.id));
    return goals ? entries.filter((e) => !NOT_FOR_GOALS.includes(e.id)) : entries;
  };

  const subtitle = { today: dayText(today, today), inbox: "incertos ou sem data", upcoming: "7 dias", notes: "ideias e anotações" }[view];
  const openPalette = () => {
    setSettingsOpen(false);
    setPaletteOpen(true);
  };
  const empty = !model.focus && model.sections.every((s) => s.items.length === 0);

  const notice = toast && (
    <div
      className="pill toast"
      role="status"
      onMouseEnter={() => window.clearTimeout(toastTimer.current)}
      onMouseLeave={hideToastLater}
    >
      {toast.undo && (
        <span className="ck">
          <Icon name="check" />
        </span>
      )}
      <span>{toast.msg}</span>
      {toast.undo && (
        <button className="toast-undo" onClick={() => void doUndo()} title={keysOf("undo")}>
          Desfazer <span className="k">{keysOf("undo")}</span>
        </button>
      )}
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
          onArea={filterArea}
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
                    drag={drag}
                    renderItem={(item) => <ItemRow key={item.id} {...rowProps(item)} />}
                  />
                ) : (
                  /* Vazio não é lista: sem listbox, o CTA não fica dentro de um papel que só aceita opções. */
                  <div className="list" role={empty ? undefined : "listbox"} aria-multiselectable={empty ? undefined : true} aria-label={empty ? undefined : TITLES[view]}>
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
                                        onToday: () => act(actions.bringToToday, [item]),
                                        onDay: (date) => act(actions.deferTo(date), [item]),
                                        onDrop: () => act(actions.discard, [item]),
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
                {view === "notes" && noteOpen && selected && !grouped && (
                  <NotePanel
                    key={selected.id}
                    note={selected}
                    field={noteField}
                    onSave={saveNote(selected.id)}
                    onClose={() => setNoteOpen(false)}
                  />
                )}
                {view === "today" && (
                  <Timeline
                    items={items}
                    now={now}
                    drag={drag}
                    onGrab={(e, item, grab) => startDrag(e, [item], { grab })}
                    onPlan={openPlan}
                  />
                )}
              </div>
              {tip && (
                <WeekTip
                  relief={tip}
                  items={items}
                  today={today}
                  onMove={() => act(actions.deferTo(tip.to), [tip.item])}
                  onIgnore={() => setIgnoredDays((days) => new Set(days).add(tip.from))}
                />
              )}
            </>
          )}
          {grouped && (
            <SelectionBar
              count={marked.length}
              actions={[
                { id: "done", label: marked.every((i) => i.status === "done") ? "Reabrir" : "Concluir", run: () => act(actions.toggleDone) },
                { id: "defer", label: "Amanhã", run: () => act(actions.deferToTomorrow, dated) },
                { id: "day", label: "Outro dia", run: (at) => openMenu(marked, at, "day") },
                { id: "area", label: "Área", run: (at) => openMenu(marked, at, "area") },
                { id: "copy", label: "Copiar", run: () => copy(marked) },
                { id: "escape", label: "Limpar", run: () => setMarks(NO_MARKS) },
              ]}
            />
          )}
          {paletteOpen && (
            <Palette
              actions={paletteActions.filter((a) => dated.length || !NOT_FOR_GOALS.includes(a.id))}
              items={items}
              today={today}
              onToggle={(item) => change(actions.toggleDone, [item])}
              onCopy={(item) => copy([item])}
              onMenu={(item, at) => openMenu([item], at)}
              onClose={() => setPaletteOpen(false)}
              onPickItem={showItem}
            />
          )}
        </main>
      </div>
      <StatusBar
        shortcut={shortcutKeys}
        view={view}
        grouped={grouped}
        onCapture={capture}
        onPalette={openPalette}
        onShortcuts={() => setShortcutsOpen(true)}
      />

      {settingsOpen && <Settings status={shortcut} onClose={() => setSettingsOpen(false)} />}
      {shortcutsOpen && <Shortcuts global={shortcutKeys} onClose={() => setShortcutsOpen(false)} />}
      {menu && (
        <ItemMenu
          label={menu.items.length === 1 ? `Ações de “${menu.items[0]!.title}”` : `Ações de ${menu.items.length} itens`}
          entries={menuEntries(menu.items, menu.selection)}
          at={menu.at}
          open={menu.open}
          onClose={() => setMenu(null)}
        />
      )}
      {drag && !drag.over?.time && (
        <div className="drag-ghost" ref={ghost} aria-hidden>
          {drag.items.length > 1 ? `${drag.items.length} itens` : drag.items[0]!.title}
        </div>
      )}
      {notice}
    </div>
  );
}
