import { expect, it } from "vitest";
import { addTime, betterDuration, clock, isEnding, startTimer, timeLeft, timeSpent, toggleTimer, warnAt } from "./focus";

const MIN = 60_000;
const shown = (t: ReturnType<typeof startTimer>, now: number) => clock(timeLeft(t, now));

it("conta pela hora real, mesmo sem atualizar no meio", () => {
  const t = startTimer(0, 25);
  expect(shown(t, 0)).toBe("25:00");
  expect(shown(t, 500)).toBe("25:00");
  expect(shown(t, 10 * MIN)).toBe("15:00");
  expect(shown(t, 90 * MIN)).toBe("00:00");
});

it("a pausa não gasta tempo", () => {
  const paused = toggleTimer(startTimer(0, 25), 10 * MIN);
  expect(shown(paused, 60 * MIN)).toBe("15:00");
  expect(shown(toggleTimer(paused, 60 * MIN), 65 * MIN)).toBe("10:00");
});

it("+5 min vale correndo, pausado e depois do fim", () => {
  const t = startTimer(0, 25);
  expect(shown(addTime(t, 10 * MIN), 10 * MIN)).toBe("20:00");
  expect(shown(addTime(toggleTimer(t, 10 * MIN), 30 * MIN), 40 * MIN)).toBe("20:00");
  expect(shown(addTime(t, 60 * MIN), 61 * MIN)).toBe("04:00");
  expect(addTime(t, 0).totalMs).toBe(30 * MIN);
});

it("o tempo gasto não conta pausas nem o que passou do fim", () => {
  const t = startTimer(0, 25);
  expect(timeSpent(t, 10 * MIN)).toBe(10 * MIN);
  const paused = toggleTimer(t, 10 * MIN);
  expect(timeSpent(paused, 60 * MIN)).toBe(10 * MIN);
  const again = toggleTimer(paused, 60 * MIN);
  expect(timeSpent(again, 65 * MIN)).toBe(15 * MIN);
  const more = addTime(again, 65 * MIN);
  expect(timeSpent(more, 65 * MIN)).toBe(15 * MIN);
  expect(timeSpent(more, 200 * MIN)).toBe(30 * MIN);
});

it("avisa uma vez quando faltam 5 minutos, e não em foco curto", () => {
  const t = startTimer(0, 25);
  expect(warnAt(t)).toBe(20 * MIN);
  expect(isEnding(t, 19 * MIN)).toBe(false);
  expect(isEnding(t, 20 * MIN)).toBe(true);
  expect(warnAt(toggleTimer(t, 10 * MIN))).toBeNull();

  expect(warnAt(addTime(t, 10 * MIN))).toBe(25 * MIN);
  const late = addTime(t, 22 * MIN);
  expect(warnAt(late)).toBeNull();
  expect(isEnding(late, 29 * MIN)).toBe(false);

  expect(warnAt(startTimer(0, 10))).toBeNull();
  expect(warnAt(addTime(startTimer(0, 10), MIN))).toBeNull();
});

it("só sugere outra duração quando muda de verdade", () => {
  expect(betterDuration(40 * 60, 30)).toBe(40);
  expect(betterDuration(38 * 60, 30)).toBe(40);
  expect(betterDuration(31 * 60, 30)).toBeNull();
  expect(betterDuration(12 * 60, 30)).toBe(10);
  expect(betterDuration(90, 30)).toBeNull();
});
