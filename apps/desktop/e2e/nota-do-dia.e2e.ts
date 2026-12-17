import { emit, expect, settings, test, TODAY } from "./lapso";

test("concluir na nota risca, desce e atualiza a janela principal", async ({ open, lapso }) => {
  lapso.add({ title: "Regar as plantas", date: TODAY, time: "16:00" });
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "16:30" });
  lapso.add({ title: "Comprar ração", date: TODAY });
  const main = await open();
  const page = await open("nota");
  const rows = page.getByRole("listitem");
  const titles = page.locator("li .ti");
  const box = page.getByRole("checkbox", { name: "Concluir Regar as plantas" });
  await expect(page.getByText("0 de 3")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(2);

  await box.click();
  await expect(box).toBeChecked();
  await expect(titles).toHaveText(["Call com o cliente", "Comprar ração", "Regar as plantas"]);
  await expect(rows.last()).toHaveClass("done");
  await expect(page.getByText("1 de 3")).toBeVisible();
  await expect(main.getByRole("option")).toHaveCount(2);

  await box.click();
  await expect(box).not.toBeChecked();
  await expect(titles).toHaveText(["Regar as plantas", "Call com o cliente", "Comprar ração"]);
  expect(lapso.query("SELECT status FROM items").map((r) => r.status)).toEqual(["open", "open", "open"]);

  await box.click();
  await expect(box).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(box).not.toBeChecked();
  await expect(page.getByRole("status")).toHaveText("Desfeito");
});

test("guardada, a nota vira aba, e o clique abre de novo", async ({ open, lapso }) => {
  lapso.add({ title: "Regar as plantas", date: TODAY, time: "16:00" });
  const page = await open("nota");
  await page.getByRole("button", { name: "Guardar na borda" }).click();
  await expect.poll(() => lapso.called("nota_tab").at(-1)?.args).toEqual({ on: true });
  await page.mouse.move(600, 600);
  await emit(page, "nota", { side: "end", tab: true, drag: false, pinned: true, stow: false, pull: [null, null] });
  const tab = page.getByRole("button", { name: "Abrir a nota do dia" });
  await expect(tab).toHaveText("16:00");
  await expect(page.locator(".nota-full")).toHaveAttribute("inert");
  await expect.poll(() => lapso.called("nota_area").at(-1)?.args.area).toEqual([268, 0, 56, 152]);
  await tab.press("Enter");
  await expect.poll(() => lapso.called("nota_tab").at(-1)?.args).toEqual({ on: false });
});

test("o alfinete tira a nota de cima das outras janelas", async ({ open, lapso }) => {
  const page = await open("nota");
  const pin = page.getByRole("button", { name: "Manter por cima" });
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await pin.click();
  await expect.poll(() => lapso.called("nota_pin").at(-1)?.args).toEqual({ on: false });
  await emit(page, "nota", { side: "end", tab: false, drag: false, pinned: false, stow: false, pull: [null, null] });
  await expect(pin).toHaveAttribute("aria-pressed", "false");
});

test("o que é de outros dias vira um link discreto, fora da conta de hoje", async ({ open, lapso }) => {
  lapso.add({ title: "Regar as plantas", date: TODAY });
  lapso.add({ title: "Ver o seguro", date: "2026-12-08" });
  lapso.add({ title: "Lavar o carro", date: "2026-12-09" });
  const main = await open();
  const page = await open("nota");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("0 de 1")).toBeVisible();
  await page.getByRole("button", { name: "2 de outros dias" }).click();
  await expect(main.getByRole("option", { selected: true })).toContainText("Lavar o carro");
  expect(lapso.called("show_main")).toHaveLength(1);
});

test("a nota liga nos Ajustes e acompanha a bandeja", async ({ open, lapso }) => {
  const page = await settings(open, "Geral");
  const toggle = page.getByRole("switch", { name: "Nota do dia" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect.poll(() => lapso.called("nota_show").at(-1)?.args).toEqual({ on: true });
  await emit(page, "nota-shown", true);
  await expect(toggle).toBeChecked();
});
