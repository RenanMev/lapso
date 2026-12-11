import { expect, test, TODAY } from "./lapso";

test.beforeEach(({ lapso }) => {
  lapso.add({ title: "Revisar o texto", date: TODAY });
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "16:30" });
});

test("o relógio pausa, ganha tempo e avisa no fim sem concluir", async ({ open, lapso }) => {
  const page = await open();
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await page.keyboard.press("Enter");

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

  await page.clock.fastForward("16:00");
  await expect(page.getByText("dá pra ir fechando")).toBeVisible();
  await page.clock.fastForward("25:00");
  await expect(clock).toHaveText("00:00");
  await expect(page.getByText("acabou o tempo")).toBeVisible();
  expect(lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "open" }]);
});

test("capturar não sai do foco, e concluir pode ser desfeito", async ({ open, lapso }) => {
  const page = await open();
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await page.keyboard.press("Enter");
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
  await page.keyboard.press("Enter");
  await expect(page.getByRole("timer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  await expect(page.getByText("Revisar o texto")).toBeVisible();
  expect(lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "open" }]);
  expect(lapso.called("set_focus_alarm").at(-1)!.args.endsAt).toBeNull();
});

test("escolher o tempo e o primeiro passo, e ver quanto levou", async ({ open, lapso }) => {
  const item = () => lapso.query("SELECT status, spent_sec, duration_min FROM items WHERE title = 'Revisar o texto'")[0]!;
  const page = await open();
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "45 min" }).click();
  await page.getByLabel("Por onde você começa?").fill("abrir a caixa de texto");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Primeiro: abrir a caixa de texto")).toBeVisible();
  await page.clock.fastForward("12:00");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  expect(item()).toMatchObject({ status: "open", duration_min: null });
  expect(Math.round(Number(item().spent_sec) / 60)).toBe(12);

  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await expect(page.getByRole("button", { name: "45 min" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await page.clock.fastForward("28:00");
  await page.keyboard.press("x");
  await expect(page.getByText("Feito em 40 min")).toBeVisible();
  await page.getByRole("button", { name: "Guardar 40 min" }).click();
  await expect.poll(item).toMatchObject({ status: "done", duration_min: 40 });
  await expect(page.getByRole("button", { name: "Guardar 40 min" })).toBeHidden();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(item).toMatchObject({ status: "open", duration_min: null });
  expect(Math.round(Number(item().spent_sec) / 60)).toBe(40);
});
