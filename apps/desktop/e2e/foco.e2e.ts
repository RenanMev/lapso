import { expect, test, TODAY } from "./lapso";

test.beforeEach(({ lapso }) => {
  lapso.add({ title: "Revisar o texto", date: TODAY });
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "16:30" });
});

test("o relógio pausa, ganha tempo e avisa no fim sem concluir", async ({ open, lapso }) => {
  const page = await open();
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");

  const clock = page.getByRole("timer");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Revisar o texto");
  await expect(clock).toHaveText(/^(25:00|24:5\d)$/);
  await expect(page.getByText("Depois: Call com o cliente, 16:30")).toBeVisible();

  await page.clock.fastForward("10:00");
  await expect(clock).toHaveText(/^14:5\d$/);

  await page.getByRole("button", { name: "Pausar" }).click();
  const paused = await clock.textContent();
  await page.clock.fastForward("30:00");
  await expect(clock).toHaveText(paused!);
  await page.getByRole("button", { name: "+5 min" }).click();
  await expect(clock).toHaveText(/^19:5\d$/);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(clock).toHaveText(/^19:[45]\d$/);

  await page.clock.fastForward("25:00");
  await expect(clock).toHaveText("00:00");
  await expect(page.getByText("acabou o tempo")).toBeVisible();
  expect(lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "open" }]);
});

test("capturar não sai do foco, e concluir pode ser desfeito", async ({ open, lapso }) => {
  const page = await open();
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await expect(page.getByRole("timer")).toBeVisible();
  await page.keyboard.press("n");
  await page.keyboard.press("n");
  await expect.poll(() => lapso.called("show_capture").length).toBe(1);
  await expect(page.getByRole("timer")).toBeVisible();

  const done = () => lapso.query("SELECT title FROM items WHERE status = 'done'");
  await page.keyboard.press("x");
  await expect(page.getByRole("timer")).toBeHidden();
  expect(done()).toEqual([{ title: "Revisar o texto" }]);
  expect(lapso.called("set_focus_alarm").at(-1)!.args.endsAt).toBeNull();

  await page.keyboard.press("Control+z");
  await expect.poll(done).toEqual([]);
});

test("Esc sai e cancela o aviso", async ({ open, lapso }) => {
  const page = await open();
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await expect(page.getByRole("timer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  await expect(page.getByText("Revisar o texto")).toBeVisible();
  expect(lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "open" }]);
  expect(lapso.called("set_focus_alarm").at(-1)!.args.endsAt).toBeNull();
});
