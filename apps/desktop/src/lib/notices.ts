import { getSetting, setSetting } from "./db";

export const LEADS = [5, 10, 15, 30];

/** Quem lê isso e avisa é o Rust (`notices.rs`). */
export interface NoticeSettings {
  on: boolean;
  /** Minutos antes de cada evento. */
  lead: number;
  /** Segurar lembretes e tarefas até o foco acabar. */
  wait: boolean;
  /** Mostrar o título do item no aviso. */
  title: boolean;
}

export const DEFAULT_NOTICES: NoticeSettings = { on: true, lead: 10, wait: true, title: true };

export async function getNoticeSettings(): Promise<NoticeSettings> {
  const [on, lead, wait, title] = await Promise.all(["on", "lead", "wait", "title"].map((k) => getSetting(`notices_${k}`)));
  return { on: on !== "0", lead: Number(lead) || DEFAULT_NOTICES.lead, wait: wait !== "0", title: title !== "0" };
}

export async function saveNoticeSettings(settings: NoticeSettings): Promise<void> {
  for (const [key, value] of Object.entries(settings)) await setSetting(`notices_${key}`, String(Number(value)));
}
