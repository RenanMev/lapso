import { expect, test, TODAY } from "./lapso";
import type { Page } from "@playwright/test";

const row = (page: Page, text: string) => page.getByRole("option").filter({ hasText: text });

test("a barra reconhece a meta sem IA e mostra em Hoje", async ({ open, lapso }) => {
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("preciso ler 12 livros até 20/12");
  await expect(bar.getByRole("img", { name: "Meta" })).toBeVisible();
  await expect(bar.getByText("0 de 12 · até 20/12")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT type, title, date, time, goal_target, goal_period, in_inbox, ai_status FROM items")).toEqual([
    { type: "goal", title: "Ler 12 livros", date: "2026-12-20", time: null, goal_target: 12, goal_period: null, in_inbox: 0, ai_status: "skipped" },
  ]);
  const page = await open();
  await expect(page.getByText("Metas", { exact: true })).toBeVisible();
  await expect(row(page, "Ler 12 livros")).toContainText("0 de 12 · até 20/12");
});

test("avançar com o teclado, com a marca e com o número, e desfazer", async ({ open, lapso }) => {
  lapso.add({ id: "livros", title: "Ler 12 livros", type: "goal", date: "2026-12-20", goal_target: 12, goal_progress: 3 });
  const page = await open();
  const progress = () => lapso.query("SELECT goal_progress FROM items WHERE id = 'livros'")[0]!.goal_progress;
  await expect(row(page, "livros")).toContainText("3 de 12");
  await page.keyboard.press("+");
  await page.keyboard.press("Shift++");
  await expect(row(page, "livros")).toContainText("5 de 12");
  await page.keyboard.press("Control+z");
  await expect(row(page, "livros")).toContainText("4 de 12");
  await row(page, "livros").getByRole("button", { name: "Avançar meta" }).click();
  await expect(row(page, "livros")).toContainText("5 de 12");

  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: /^Hora/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Progresso" }).click();
  await page.getByRole("textbox", { name: "Progresso" }).fill("40");
  await page.keyboard.press("Enter");
  await expect.poll(progress).toBe(12);
  await page.keyboard.press("+");
  await expect(page.getByText("Essa meta já chegou lá.")).toBeVisible();
  // Chegar ao alvo não conclui sozinho; o X conclui.
  expect(lapso.query("SELECT status FROM items")).toEqual([{ status: "open" }]);
  await page.keyboard.press("x");
  await expect.poll(() => lapso.query("SELECT status FROM items")).toEqual([{ status: "done" }]);
});

test("a meta de ritmo recomeça no dia seguinte e na semana seguinte", async ({ open, lapso }) => {
  lapso.add({ title: "Estudar 2h", type: "goal", goal_target: 1, goal_period: "day" });
  lapso.add({ title: "Correr", type: "goal", goal_target: 3, goal_period: "week", goal_progress: 3, goal_at: "2026-12-06", created_at: "2026-12-10T20:00:00.000Z" });
  lapso.add({ title: "Beber água", type: "goal", goal_target: 2, goal_period: "day", goal_progress: 2, goal_at: "2026-12-09", created_at: "2026-12-10T21:00:00.000Z" });
  const page = await open();
  await expect(row(page, "Estudar")).toContainText("todo dia");
  await expect(row(page, "Correr")).toContainText("0 de 3 esta semana");
  await expect(row(page, "água")).toContainText("0 de 2 hoje");
  await page.keyboard.press("=");
  await expect(row(page, "Estudar")).toContainText("feito hoje");
  await row(page, "Correr").getByRole("button", { name: "Avançar meta" }).click();
  await expect(row(page, "Correr")).toContainText("1 de 3 esta semana");
  expect(lapso.query("SELECT goal_at FROM items WHERE title = 'Correr'")).toEqual([{ goal_at: TODAY }]);
});

test("adiar não muda o prazo, e o tipo troca com Y", async ({ open, lapso }) => {
  lapso.add({ id: "ovos", title: "Comprar 12 ovos", date: TODAY, time: "18:00" });
  const ovos = () => lapso.query("SELECT type, date, time, goal_target FROM items WHERE id = 'ovos'")[0];
  const page = await open();
  await expect(row(page, "ovos")).toBeVisible();
  await page.keyboard.press("y");
  await page.getByRole("menuitemradio", { name: "Meta" }).click();
  const goal = { type: "goal", date: TODAY, time: null, goal_target: 12 };
  await expect.poll(ovos).toEqual(goal);
  await expect(row(page, "ovos")).toContainText("0 de 12 · até hoje");
  await page.keyboard.press("d");
  await page.keyboard.press("t");
  await page.waitForTimeout(300);
  expect(ovos()).toEqual(goal);
  await page.keyboard.press("Control+z");
  await expect.poll(ovos).toEqual({ type: "task", date: TODAY, time: "18:00", goal_target: null });
});

test("editar o texto de uma meta mantém o que ele não diz", async ({ open, lapso }) => {
  lapso.add({ title: "Estudar 2h", type: "goal", goal_target: 1, goal_period: "day", goal_progress: 1, goal_at: TODAY });
  const page = await open();
  await expect(row(page, "Estudar")).toBeVisible();
  await page.keyboard.press("e");
  await page.getByRole("textbox", { name: "Título" }).fill("estudar 3h");
  await page.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT title, time, goal_target, goal_period, goal_progress FROM items")).toEqual([
    { title: "Estudar 3h", time: null, goal_target: 1, goal_period: "day", goal_progress: 1 },
  ]);
});

test("trocar de meta para tarefa sem dia leva ao Inbox, em vez de sumir", async ({ open, lapso }) => {
  lapso.add({ id: "estudar", title: "Estudar 2h", type: "goal", goal_target: 1, goal_period: "day" });
  const page = await open();
  await expect(row(page, "Estudar")).toBeVisible();
  await page.keyboard.press("y");
  await page.getByRole("menuitemradio", { name: "Tarefa" }).click();
  await expect.poll(() => lapso.query("SELECT type, in_inbox FROM items")).toEqual([{ type: "task", in_inbox: 1 }]);
});

test("numa seleção com meta e tarefa, a hora e o adiar só mudam a tarefa", async ({ open, lapso }) => {
  lapso.add({ id: "pao", title: "Comprar pão", date: TODAY });
  lapso.add({ id: "livros", title: "Ler 12 livros", type: "goal", date: "2026-12-20", goal_target: 12 });
  const rows = () => lapso.query("SELECT id, date, time FROM items ORDER BY id");
  const page = await open();
  await expect(row(page, "livros")).toBeVisible();
  await page.keyboard.press("Shift+J");
  await page.keyboard.press("h");
  await page.getByRole("textbox", { name: "Hora" }).fill("18h");
  await page.keyboard.press("Enter");
  await expect.poll(rows).toEqual([{ id: "livros", date: "2026-12-20", time: null }, { id: "pao", date: TODAY, time: "18:00" }]);
  await page.keyboard.press("d");
  await expect.poll(rows).toEqual([{ id: "livros", date: "2026-12-20", time: null }, { id: "pao", date: "2026-12-11", time: "18:00" }]);
});
