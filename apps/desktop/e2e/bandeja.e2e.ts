import { expect, test, TODAY } from "./lapso";

test("o painel da bandeja mostra o dia e leva à captura e ao app", async ({ open, lapso }) => {
  lapso.add({ title: "Café com a equipe", type: "event", date: TODAY, time: "15:00" });
  for (const n of [1, 2, 3, 4]) lapso.add({ title: `Tarefa ${n}`, date: TODAY });
  lapso.add({ title: "Só amanhã", date: "2026-12-11" });
  lapso.add({ title: "Sem dia", in_inbox: 1 });
  const page = await open("tray");

  const rows = page.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveText("15:00Café com a equipeem 39 min");
  await expect(page.getByText("e mais 1")).toBeVisible();
  await expect(page.getByText("1 no Inbox esperando você")).toBeVisible();

  await page.getByRole("button", { name: "Capturar" }).click();
  await page.getByRole("button", { name: "Abrir o Lapso" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => lapso.called("show_capture").length).toBe(1);
  await expect.poll(() => lapso.called("show_main").length).toBe(1);
  await expect.poll(() => lapso.called("plugin:window|hide").length).toBe(1);
});

test("o painel da bandeja sem nada pra hoje", async ({ open }) => {
  const page = await open("tray");
  await expect(page.getByText("Nada mais pra hoje.")).toBeVisible();
  await expect(page.getByText("Inbox zerado")).toBeVisible();
});

test("o tempo até o próximo item anda com o painel aberto", async ({ open, lapso }) => {
  lapso.add({ title: "Café com a equipe", type: "event", date: TODAY, time: "15:00" });
  lapso.add({ title: "Aula de violão", type: "event", date: TODAY, time: "19:00" });
  lapso.add({ title: "Regar as plantas", date: TODAY });
  const page = await open("tray");
  const rows = page.getByRole("listitem");
  await expect(rows).toHaveText(["15:00Café com a equipeem 39 min", "19:00Aula de violão", "Regar as plantas"]);
  await page.clock.fastForward("10:00");
  await expect(rows.first()).toContainText("em 29 min");
  await page.clock.fastForward("30:00");
  await expect(rows.first()).toContainText("até 16:00");
  await page.clock.fastForward("01:00:00");
  await expect(rows.first()).toContainText("19:00Aula de violãoem 2h59");
  await page.clock.fastForward("05:00:00");
  await expect(rows).toHaveText(["Regar as plantas"]);
});

test("concluir pela bandeja atualiza a janela principal, e dá para desfazer", async ({ open, lapso }) => {
  lapso.add({ title: "Regar as plantas", date: TODAY, time: "16:00" });
  lapso.add({ title: "Responder o e-mail", date: TODAY, time: "17:00" });
  const main = await open();
  const page = await open("tray");
  const rows = page.getByRole("listitem");
  const status = () => lapso.query("SELECT status FROM items ORDER BY time").map((r) => r.status);
  await expect(rows).toHaveCount(2);
  await expect(main.getByRole("option")).toHaveCount(2);

  await page.getByRole("button", { name: "Concluir Regar as plantas" }).click();
  await expect(rows).toHaveCount(1);
  await expect(main.getByRole("option")).toHaveCount(1);
  expect(lapso.called("show_main")).toEqual([]);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(rows).toHaveCount(2);
  await expect(main.getByRole("option")).toHaveCount(2);
  await expect(page.getByRole("status")).toHaveText("Desfeito");

  // Dois X seguidos valem para dois itens, e o Ctrl+Z traz o último de volta.
  await page.keyboard.press("k");
  await page.keyboard.press("x");
  await page.keyboard.press("x");
  await expect.poll(status).toEqual(["done", "done"]);
  await expect(page.getByText("Nada mais pra hoje.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Desfazer" })).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect.poll(status).toEqual(["done", "open"]);
});

test("clicar num item abre ele em Hoje, e o Inbox é um link", async ({ open, lapso }) => {
  lapso.add({ title: "Regar as plantas", date: TODAY, time: "16:00" });
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "16:30" });
  lapso.add({ title: "Ver o seguro", in_inbox: 1 });
  const main = await open();
  const page = await open("tray");
  const selected = main.getByRole("option", { selected: true });
  await expect(selected).toContainText("Regar as plantas");
  await page.getByText("1 no Inbox esperando você").click();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/Inbox/);

  await page.getByText("Call com o cliente").click();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/Hoje/);
  await expect(selected).toContainText("Call com o cliente");
  expect(lapso.called("show_main")).toHaveLength(2);
});

test("na bandeja, J e K andam, Enter abre, e marcar o texto não abre", async ({ open, lapso }) => {
  lapso.add({ title: "Regar as plantas", date: TODAY, time: "16:00" });
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "16:30" });
  const main = await open();
  const page = await open("tray");
  const current = page.locator("li[aria-current]");
  await expect(current).toContainText("Regar as plantas");
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  await expect(current).toContainText("Call com o cliente");
  await page.keyboard.press("k");
  await expect(current).toContainText("Regar as plantas");
  await page.keyboard.press("j");

  const box = (await page.getByText("Call com o cliente").boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()!.toString())).not.toBe("");
  expect(lapso.called("show_main")).toEqual([]);

  await page.keyboard.press("Enter");
  await expect(main.getByRole("option", { selected: true })).toContainText("Call com o cliente");
  expect(lapso.called("show_main")).toHaveLength(1);
});
