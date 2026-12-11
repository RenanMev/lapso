/** Utilitários de data em horário local. Datas são strings YYYY-MM-DD, horas HH:MM. */

const pad = (n: number) => String(n).padStart(2, "0");

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toHHMM(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Data e hora local sem fuso, ex.: 2026-12-08T14:30. */
export function toLocalStamp(d: Date): string {
  return `${toISODate(d)}T${toHHMM(d)}`;
}

export function fromISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

/** Combina data e hora locais num Date. */
export function at(date: string, time: string | null): Date {
  const d = fromISODate(date);
  if (time) {
    const [h, m] = time.split(":").map(Number);
    d.setHours(h ?? 0, m ?? 0, 0, 0);
  }
  return d;
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function startOfDay(d: Date): Date {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((fromISODate(b).getTime() - fromISODate(a).getTime()) / 86_400_000);
}

/** Que horas são `leadMin` minutos antes de `time`. */
export function noticeAt(time: string, leadMin: number): string {
  const d = at("2000-01-01", time);
  d.setMinutes(d.getMinutes() - leadMin);
  return toHHMM(d);
}

const WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const WEEKDAYS_LONG = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "hoje", "amanhã", "qui 10/12" ou "10/12/2027". */
export function formatDay(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "hoje";
  if (diff === 1) return "amanhã";
  if (diff === -1) return "ontem";
  const d = fromISODate(date);
  const base = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  if (diff > 1 && diff < 7) return `${WEEKDAYS_SHORT[d.getDay()]} ${base}`;
  if (d.getFullYear() !== fromISODate(today).getFullYear()) return `${base}/${d.getFullYear()}`;
  return base;
}

/** "Quinta, 10 de dez". */
export function formatDayLong(date: string): string {
  const d = fromISODate(date);
  const w = WEEKDAYS_LONG[d.getDay()]!;
  return `${w[0]!.toUpperCase()}${w.slice(1)}, ${d.getDate()} de ${MONTHS_SHORT[d.getMonth()]}`;
}

export function formatDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${pad(m)}` : `${h}h`;
}

export function addMinutesToTime(time: string, min: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + min;
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
}
