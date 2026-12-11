import { expect, it } from "vitest";
import { addTime, clock, startTimer, timeLeft, toggleTimer } from "./focus";

const MIN = 60_000;
const shown = (t: ReturnType<typeof startTimer>, now: number) => clock(timeLeft(t, now));

it("conta pela hora real, mesmo sem atualizar no meio", () => {
  const t = startTimer(0);
  expect(shown(t, 0)).toBe("25:00");
  expect(shown(t, 500)).toBe("25:00");
  expect(shown(t, 10 * MIN)).toBe("15:00");
  expect(shown(t, 90 * MIN)).toBe("00:00");
});

it("a pausa não gasta tempo", () => {
  const paused = toggleTimer(startTimer(0), 10 * MIN);
  expect(shown(paused, 60 * MIN)).toBe("15:00");
  expect(shown(toggleTimer(paused, 60 * MIN), 65 * MIN)).toBe("10:00");
});

it("+5 min vale correndo, pausado e depois do fim", () => {
  const t = startTimer(0);
  expect(shown(addTime(t, 10 * MIN), 10 * MIN)).toBe("20:00");
  expect(shown(addTime(toggleTimer(t, 10 * MIN), 30 * MIN), 40 * MIN)).toBe("20:00");
  expect(shown(addTime(t, 60 * MIN), 61 * MIN)).toBe("04:00");
  expect(addTime(t, 0).totalMs).toBe(30 * MIN);
});
