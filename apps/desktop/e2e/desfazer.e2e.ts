import { expect, freeze, test, TODAY } from "./lapso";

const status = "SELECT status FROM items";

test("o aviso tem Desfazer, e não some com o mouse em cima", async ({ open, lapso }) => {
  lapso.add({ title: "Responder o e-mail", date: TODAY });
  const page = await open();
  await freeze(page);

  await page.keyboard.press("x");
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Concluído");
  await toast.hover();
  await page.clock.runFor(10_000);
  await expect(toast).toBeVisible();

  await toast.getByRole("button", { name: /Desfazer/ }).click();
  await expect.poll(() => lapso.query(status)).toEqual([{ status: "open" }]);

  // Sem o mouse em cima, some em 6 segundos.
  await page.mouse.move(5, 300);
  await page.keyboard.press("x");
  await expect(toast).toContainText("Concluído");
  await page.clock.runFor(6_500);
  await expect(toast).toHaveCount(0);
});

test("o histórico continua depois de reabrir o Lapso, e refazer também", async ({ open, lapso }) => {
  lapso.add({ title: "Responder o e-mail", date: TODAY });
  const first = await open();
  await first.keyboard.press("x");
  await expect(first.getByRole("status")).toContainText("Concluído");
  await first.close();

  const again = await open();
  await again.keyboard.press("Control+z");
  await expect(again.getByRole("status")).toContainText("Desfeito: concluído");
  expect(lapso.query(status)).toEqual([{ status: "open" }]);
  await again.close();

  const third = await open();
  await third.keyboard.press("Control+Shift+z");
  await expect.poll(() => lapso.query(status)).toEqual([{ status: "done" }]);
});

test("o histórico guarda só as últimas 20 ações", async ({ open, lapso }) => {
  const at = (n: number) => `2026-12-10T12:${String(n).padStart(2, "0")}:00.000Z`;
  for (let n = 0; n < 22; n++) lapso.add({ title: `Tarefa ${n}`, date: TODAY, created_at: at(n) });
  const page = await open();
  const selected = page.getByRole("option", { selected: true }).locator(".ti");
  for (let n = 0; n < 22; n++) {
    await expect(selected).toHaveText(`Tarefa ${n}`);
    await page.keyboard.press("x");
    await expect.poll(() => lapso.query("SELECT id FROM items WHERE status = 'done'").length).toBe(n + 1);
  }
  await expect(page.getByRole("status")).toContainText("Concluído");
  await expect.poll(() => JSON.parse(String(lapso.settings().history)).undo.length).toBe(20);
  expect(JSON.parse(String(lapso.settings().history)).undo.at(-1).items[0].title).toBe("Tarefa 21");
});

test("Desfazer na barra tira o que a captura criou, e Ctrl+Z no Lapso também", async ({ open, lapso }) => {
  const main = await open();
  const bar = await open("capture");

  await bar.getByLabel("Capturar").fill("comprar pão e pagar o boleto sexta");
  await freeze(bar);
  await bar.keyboard.press("Enter");
  const saved = bar.getByRole("status");
  await expect(saved).toContainText("+1");
  await saved.getByRole("button", { name: /Desfazer/ }).click();
  await expect(saved).toContainText("Desfeito");
  expect(lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "discarded" }]);

  // Ctrl+Shift+Z no Lapso traz de volta, e Ctrl+Z desfaz de novo.
  await main.keyboard.press("Control+Shift+z");
  await expect.poll(() => lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "open" }]);
  await main.keyboard.press("Control+z");
  await expect.poll(() => lapso.query("SELECT DISTINCT status FROM items")).toEqual([{ status: "discarded" }]);
});

test("Ctrl+Z na barra, logo depois de salvar, desfaz; Abrir mostra o item no Lapso", async ({ open, lapso }) => {
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("comprar pão");
  await freeze(bar);
  await bar.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toContainText("Comprar pão");
  await bar.keyboard.press("Control+z");
  await expect(bar.getByRole("status")).toContainText("Desfeito");
  expect(lapso.query(status)).toEqual([{ status: "discarded" }]);
  await bar.clock.resume();
  await expect.poll(() => lapso.called("hide_capture").length).toBe(1);

  const main = await open();
  await bar.getByLabel("Capturar").fill("pagar o boleto sexta");
  await freeze(bar);
  await bar.keyboard.press("Enter");
  await bar.getByRole("status").getByRole("button", { name: "Abrir" }).click();
  expect(lapso.called("show_main")).toHaveLength(1);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Próximos");
  await expect(main.getByRole("option", { selected: true })).toContainText("Pagar o boleto");
});
