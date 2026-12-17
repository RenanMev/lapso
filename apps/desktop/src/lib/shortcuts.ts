/**
 * Todos os atalhos da janela principal, num lugar só. A tela de atalhos (`?`),
 * a paleta, a barra lateral e o registro no `tinykeys` leem daqui.
 */
export const SHORTCUT_GROUPS = ["Geral", "Na captura", "Na busca", "Na bandeja", "Ir para", "Lista", "Item", "Inbox", "Notas"] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

export interface Shortcut {
  id: string;
  label: string;
  group: ShortcutGroup;
  /** Como aparece na tela: "Ctrl K", "G H". */
  keys: string;
  /** Teclas no formato do `tinykeys`. Sem elas, o atalho só aparece (o sistema ou outra tela cuida dele). */
  bind?: string[];
}

export const SHORTCUTS: Shortcut[] = [
  { id: "capture", label: "Capturar", group: "Geral", keys: "N N · Ctrl N", bind: ["n n", "$mod+n"] },
  { id: "palette", label: "Comandos e busca", group: "Geral", keys: "Ctrl K · Ctrl F", bind: ["$mod+k", "$mod+f"] },
  { id: "shortcuts", label: "Atalhos", group: "Geral", keys: "? · Ctrl /", bind: ["Shift+?", "$mod+/"] },
  { id: "undo", label: "Desfazer", group: "Geral", keys: "Ctrl Z", bind: ["$mod+z"] },
  { id: "redo", label: "Refazer", group: "Geral", keys: "Ctrl Shift Z", bind: ["$mod+Shift+z"] },
  { id: "plan", label: "Planejar o dia", group: "Geral", keys: "P", bind: ["p"] },
  { id: "settings", label: "Ajustes", group: "Geral", keys: "Ctrl ,", bind: ["$mod+,"] },

  { id: "new-line", label: "Nova linha, para outro item", group: "Na captura", keys: "Shift ↵" },
  { id: "last-capture", label: "Trazer de volta a última captura", group: "Na captura", keys: "↑" },

  { id: "search-toggle", label: "Concluir ou reabrir o resultado", group: "Na busca", keys: "Ctrl ↵" },
  { id: "search-menu", label: "Mais ações do resultado", group: "Na busca", keys: "Tab" },
  { id: "search-filter", label: "Tudo, abertos, concluídos, notas", group: "Na busca", keys: "Alt 1 a 4" },
  { id: "search-discarded", label: "Incluir descartados, em Concluídos", group: "Na busca", keys: "Alt 5" },

  { id: "tray-move", label: "Descer ou subir", group: "Na bandeja", keys: "J · K" },
  { id: "tray-done", label: "Concluir", group: "Na bandeja", keys: "X" },
  { id: "tray-open", label: "Abrir no Lapso", group: "Na bandeja", keys: "↵" },

  { id: "go-today", label: "Hoje", group: "Ir para", keys: "G H", bind: ["g h"] },
  { id: "go-inbox", label: "Inbox", group: "Ir para", keys: "G I", bind: ["g i"] },
  { id: "go-upcoming", label: "Próximos", group: "Ir para", keys: "G P", bind: ["g p"] },
  { id: "go-notes", label: "Notas", group: "Ir para", keys: "G N", bind: ["g n"] },
  { id: "area-1", label: "Só Trabalho", group: "Ir para", keys: "Alt 1", bind: ["Alt+1"] },
  { id: "area-2", label: "Só Pessoal", group: "Ir para", keys: "Alt 2", bind: ["Alt+2"] },
  { id: "area-3", label: "Só Casa", group: "Ir para", keys: "Alt 3", bind: ["Alt+3"] },
  { id: "escape", label: "Limpar a seleção, tirar o filtro de área, sair de Planejar", group: "Ir para", keys: "Esc", bind: ["Escape"] },

  { id: "down", label: "Descer", group: "Lista", keys: "J · ↓", bind: ["j", "ArrowDown"] },
  { id: "up", label: "Subir", group: "Lista", keys: "K · ↑", bind: ["k", "ArrowUp"] },
  { id: "top", label: "Topo da lista", group: "Lista", keys: "Home", bind: ["Home"] },
  { id: "bottom", label: "Fim da lista", group: "Lista", keys: "End", bind: ["End"] },

  { id: "extend-down", label: "Selecionar também o de baixo", group: "Lista", keys: "Shift J · Shift ↓", bind: ["Shift+j", "Shift+ArrowDown"] },
  { id: "extend-up", label: "Selecionar também o de cima", group: "Lista", keys: "Shift K · Shift ↑", bind: ["Shift+k", "Shift+ArrowUp"] },
  { id: "mark", label: "Marcar ou desmarcar", group: "Lista", keys: "Espaço", bind: ["Space"] },
  { id: "mark-all", label: "Selecionar todos da seção", group: "Lista", keys: "Ctrl A", bind: ["$mod+a"] },

  { id: "focus", label: "Focar", group: "Item", keys: "F", bind: ["f"] },
  { id: "done", label: "Concluir ou reabrir", group: "Item", keys: "X", bind: ["x"] },
  { id: "advance", label: "Avançar a meta", group: "Item", keys: "+", bind: ["+", "Shift++", "="] },
  { id: "defer", label: "Adiar pra amanhã", group: "Item", keys: "D", bind: ["d"] },
  { id: "today", label: "Trazer pra hoje", group: "Item", keys: "T", bind: ["t"] },
  { id: "edit", label: "Editar o texto", group: "Item", keys: "E · ↵", bind: ["e"] },
  { id: "time", label: "Mudar a hora", group: "Item", keys: "H", bind: ["h"] },
  { id: "day", label: "Mover para outro dia", group: "Item", keys: "O", bind: ["o"] },
  { id: "day-before", label: "Passar para o dia anterior", group: "Item", keys: "Alt ←", bind: ["Alt+ArrowLeft"] },
  { id: "day-after", label: "Passar para o dia seguinte", group: "Item", keys: "Alt →", bind: ["Alt+ArrowRight"] },
  { id: "area", label: "Mudar a área", group: "Item", keys: "A", bind: ["a"] },
  { id: "duration", label: "Mudar a duração", group: "Item", keys: "U", bind: ["u"] },
  { id: "type", label: "Mudar o tipo", group: "Item", keys: "Y", bind: ["y"] },
  { id: "copy", label: "Copiar", group: "Item", keys: "Ctrl C", bind: ["$mod+c"] },
  { id: "copy-when", label: "Copiar com data e hora", group: "Item", keys: "Ctrl Shift C", bind: ["$mod+Shift+c"] },
  { id: "menu", label: "Menu do item", group: "Item", keys: "Shift F10 · Menu", bind: ["Shift+F10", "ContextMenu"] },
  { id: "discard", label: "Excluir", group: "Item", keys: "Del", bind: ["Delete"] },

  { id: "choose", label: "Escolher quando", group: "Inbox", keys: "1 a 4", bind: ["1", "2", "3", "4"] },
  { id: "enter", label: "Aceitar a primeira sugestão", group: "Inbox", keys: "↵", bind: ["Enter"] },
  { id: "drop", label: "Descartar", group: "Inbox", keys: "⌫", bind: ["Backspace"] },

  { id: "note-open", label: "Abrir a nota e escrever", group: "Notas", keys: "↵" },
  { id: "note-close", label: "Voltar à lista", group: "Notas", keys: "Esc" },
];

const BY_ID = new Map(SHORTCUTS.map((s) => [s.id, s]));

/** As teclas de um atalho, para mostrar ao lado de uma ação. */
export const keysOf = (id: string): string => BY_ID.get(id)?.keys ?? "";

/** Junta os atalhos aos que os executam, no formato do `tinykeys`. */
export function bindings(handlers: Partial<Record<string, (e: KeyboardEvent) => void>>): Record<string, (e: KeyboardEvent) => void> {
  const pairs = SHORTCUTS.flatMap((s) => {
    const fn = handlers[s.id];
    return fn ? (s.bind ?? []).map((b) => [b, fn] as const) : [];
  });
  // Sequências primeiro: o tinykeys para na primeira que reconhece, e "P" sozinho engoliria o "G P".
  const steps = (b: string) => b.split(" ").length;
  return Object.fromEntries(pairs.sort((a, b) => steps(b[0]) - steps(a[0])));
}

/** Filtra a tela de atalhos pelo nome ou pela tecla, sem acento. */
export function filterShortcuts(query: string): Shortcut[] {
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = plain(query.trim());
  return q ? SHORTCUTS.filter((s) => plain(`${s.label} ${s.keys} ${s.group}`).includes(q)) : SHORTCUTS;
}
