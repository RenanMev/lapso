import { z } from "zod";

/** Os tipos que a IA conhece. Meta é só do parser local. */
export const AI_TYPES = ["task", "event", "reminder", "note"] as const;
export const ITEM_TYPES = [...AI_TYPES, "goal"] as const;
export const AREAS = ["trabalho", "pessoal", "casa"] as const;

export type ItemType = (typeof ITEM_TYPES)[number];
/** Meta de ritmo: o progresso recomeça a cada dia ou semana. */
export type GoalPeriod = "day" | "week";
export type Area = (typeof AREAS)[number];

/** Abaixo disso o item vai pro Inbox, mesmo que tenha data. */
export const LOW_CONFIDENCE = 0.6;

/**
 * Um item extraído de um texto livre. É o formato que a IA devolve, validado
 * com zod. O parser local acrescenta as metas.
 */
export const parsedItemSchema = z.object({
  type: z.enum(AI_TYPES),
  title: z.string(),
  /** Data local no formato YYYY-MM-DD, ou null. */
  date: z.string().nullable(),
  /** Hora local no formato HH:MM, ou null. */
  time: z.string().nullable(),
  durationMin: z.number().int().nullable(),
  /** Situação em vez de horário: "depois do almoço". É só texto. */
  moment: z.string().nullable(),
  /** Minutos antes para avisar, quando a pessoa pede. Sem pedido, vale o que está em Ajustes. */
  leadMin: z.number().int().nullable(),
  area: z.enum(AREAS).nullable(),
  /** 0 a 1. */
  confidence: z.number(),
});

/** `body`: o texto de uma nota. A IA não o devolve: só guarda os links que ela deixou de fora. */
export type ParsedItem = Omit<z.infer<typeof parsedItemSchema>, "type"> & {
  type: ItemType;
  body?: string | null;
  /** Numa meta, quanto falta somar: 12 em "ler 12 livros", 3 em "correr 3x por semana". */
  target?: number | null;
  period?: GoalPeriod | null;
};

export const classifyRequestSchema = z.object({
  text: z.string().min(1).max(4000),
  /** Data e hora local de quem capturou, ex.: 2026-12-08T14:30. */
  now: z.string(),
  timezone: z.string().optional(),
});
export type ClassifyRequest = z.infer<typeof classifyRequestSchema>;

export const classifyResponseSchema = z.object({
  items: z.array(parsedItemSchema),
});

export type ItemStatus = "open" | "done" | "discarded";

/**
 * local: só o parser local rodou e a IA ainda vai rodar.
 * pending: aguardando a IA (ex.: offline).
 * done: a IA já processou.
 * skipped: salvo sem IA (Ctrl+Enter ou frase que o parser local já entendeu).
 * failed: a IA falhou de vez; fica o resultado do parser local.
 */
export type AiStatus = "pending" | "done" | "skipped" | "failed";

export interface Item extends ParsedItem {
  id: string;
  captureId: string;
  /** Texto original da captura inteira. */
  raw: string;
  status: ItemStatus;
  inInbox: boolean;
  aiStatus: AiStatus;
  userEdited: boolean;
  /** Segundos de foco. */
  spentSec: number;
  /** Evento depois do qual a tarefa foi encaixada. Se ele muda de horário, ela vai junto. */
  afterId: string | null;
  progress?: number;
  /** Dia do último progresso, YYYY-MM-DD. Diz quando uma meta de ritmo recomeça. */
  progressAt?: string | null;
  /** O texto da nota, além do título. */
  body: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type Destination = "inbox" | "today" | "upcoming" | "notes" | "goals";

export const DESTINATION_LABEL: Record<Destination, string> = {
  inbox: "Inbox",
  today: "Hoje",
  upcoming: "Próximos",
  notes: "Notas",
  goals: "Metas",
};

export const TYPE_LABEL: Record<ItemType, string> = {
  task: "Tarefa",
  event: "Evento",
  reminder: "Lembrete",
  note: "Nota",
  goal: "Meta",
};
