import { emit, expect, test, TODAY } from "./lapso";

test("o que se escolhe no aviso vale no app e desfaz", async ({ open, lapso }) => {
  lapso.add({ id: "boleto", title: "Pagar o boleto", date: TODAY, time: "14:20" });
  const item = () => lapso.query("SELECT status, date, time FROM items")[0];
  const page = await open();
  const choose = (action: string) => emit(page, "notice", { action, item: "boleto" });
  const undone = async () => {
    await page.keyboard.press("Control+z");
    await expect.poll(item).toEqual({ status: "open", date: TODAY, time: "14:20" });
  };

  await choose("done");
  await expect.poll(item).toMatchObject({ status: "done" });
  await undone();
  await choose("snooze");
  await expect.poll(item).toEqual({ status: "open", date: TODAY, time: "14:36" });
  await undone();
  await choose("tomorrow");
  await expect.poll(item).toEqual({ status: "open", date: "2026-12-11", time: "14:20" });
  await undone();
});

test("abrir pelo aviso mostra o item, e aviso de item que sumiu não quebra", async ({ open, lapso }) => {
  lapso.add({ id: "reuniao", title: "Reunião", type: "event", date: "2026-12-11", time: "00:05" });
  const page = await open();
  await emit(page, "notice", { action: "open", item: "reuniao" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Próximos");
  await expect(page.getByRole("option", { selected: true })).toContainText("Reunião");

  await emit(page, "notice", { action: "done", item: "outro" });
  await emit(page, "notice", { action: "open", item: null });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
});

test("os Ajustes guardam como avisar", async ({ open, lapso }) => {
  const page = await open();
  await page.keyboard.press("Control+,");
  const dialog = page.getByRole("dialog", { name: "Ajustes" });
  await dialog.getByRole("button", { name: "15 min" }).click();
  await dialog.getByLabel("Mostrar o título no aviso").uncheck();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  expect(lapso.settings()).toMatchObject({ notices_on: "1", notices_lead: "15", notices_wait: "1", notices_title: "0" });

  await page.keyboard.press("Control+,");
  await expect(dialog.getByRole("button", { name: "15 min" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Avisar na hora de cada item").uncheck();
  await expect(dialog.getByRole("button", { name: "15 min" })).toBeHidden();
});

test("entrar e sair do foco segura e solta os avisos", async ({ open, lapso }) => {
  lapso.add({ title: "Revisar o texto", date: TODAY });
  const page = await open();
  const last = () => lapso.called("set_focusing").at(-1)?.args.active;
  await page.getByText("Revisar o texto").click();
  await page.keyboard.press("f");
  await page.keyboard.press("Enter");
  await expect.poll(last).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(last).toBe(false);
});
