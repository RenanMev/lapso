export const FOCUS_MINUTES = [10, 15, 25, 45];
const EXTRA_MS = 5 * 60_000;
const ENDING_MS = 5 * 60_000;

export interface FocusTimer {
  totalMs: number;
  /** O que faltava quando o relógio começou a andar (ou parou). */
  leftMs: number;
  endsAt: number | null;
  /** O que já correu antes disso. Pausas não contam. */
  spentMs: number;
  /** Avisar quando o fim estiver perto: uma vez, e só em foco longo. */
  warns: boolean;
}

export function startTimer(now: number, minutes: number): FocusTimer {
  const ms = minutes * 60_000;
  return { totalMs: ms, leftMs: ms, endsAt: now + ms, spentMs: 0, warns: ms > 2 * ENDING_MS };
}

export const timeLeft = (t: FocusTimer, now: number) => (t.endsAt === null ? t.leftMs : Math.max(0, t.endsAt - now));

export const timeSpent = (t: FocusTimer, now: number) => t.spentMs + t.leftMs - timeLeft(t, now);

export const isEnding = (t: FocusTimer, now: number) => t.warns && timeLeft(t, now) <= ENDING_MS;

export const warnAt = (t: FocusTimer) => (t.warns && t.endsAt !== null ? t.endsAt - ENDING_MS : null);

export const toggleTimer = (t: FocusTimer, now: number): FocusTimer =>
  t.endsAt === null
    ? { ...t, endsAt: now + t.leftMs }
    : { ...t, spentMs: timeSpent(t, now), leftMs: timeLeft(t, now), endsAt: null };

export function addTime(t: FocusTimer, now: number): FocusTimer {
  const leftMs = timeLeft(t, now) + EXTRA_MS;
  return {
    totalMs: Math.max(t.totalMs, leftMs),
    leftMs,
    endsAt: t.endsAt === null ? null : now + leftMs,
    spentMs: timeSpent(t, now),
    warns: t.warns && !isEnding(t, now),
  };
}

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

/** Duração a sugerir pelo tempo que levou, em passos de 5 minutos. `null` se já é a que o Lapso usava. */
export function betterDuration(spentSec: number, currentMin: number): number | null {
  const min = Math.round(spentSec / 300) * 5;
  return min >= 5 && Math.abs(min - currentMin) >= 5 ? min : null;
}
