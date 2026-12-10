const FOCUS_MS = 25 * 60_000;
const EXTRA_MS = 5 * 60_000;

export interface FocusTimer {
  totalMs: number;
  leftMs: number;
  endsAt: number | null;
}

export const startTimer = (now: number): FocusTimer => ({ totalMs: FOCUS_MS, leftMs: FOCUS_MS, endsAt: now + FOCUS_MS });

export const timeLeft = (t: FocusTimer, now: number) => (t.endsAt === null ? t.leftMs : Math.max(0, t.endsAt - now));

export const toggleTimer = (t: FocusTimer, now: number): FocusTimer =>
  t.endsAt === null ? { ...t, endsAt: now + t.leftMs } : { ...t, leftMs: timeLeft(t, now), endsAt: null };

export function addTime(t: FocusTimer, now: number): FocusTimer {
  const leftMs = timeLeft(t, now) + EXTRA_MS;
  return { totalMs: Math.max(t.totalMs, leftMs), leftMs, endsAt: t.endsAt === null ? null : now + leftMs };
}

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
