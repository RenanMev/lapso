import { expect, test, TODAY } from "./lapso";

test("Ctrl+C copia o item selecionado, e Ctrl+Shift+C junta o dia e a hora", async ({ open, lapso }) => {
  lapso.add({ title: "Pagar o boleto da internet", date: TODAY, time: "19:00" });
  const page = await open();

  await page.keyboard.press("Control+c");
  await expect(page.getByRole("status")).toContainText("Copiado: “Pagar o boleto da internet”");
  expect(lapso.clipboard).toBe("Pagar o boleto da internet");

  await page.keyboard.press("Control+Shift+c");
  await expect.poll(() => lapso.clipboard).toBe("Pagar o boleto da internet · hoje 19:00");
});

test("com texto marcado, o Ctrl+C é o do sistema e a seleção não pula de item", async ({ open, lapso }) => {
  lapso.add({ title: "Pagar o boleto", date: TODAY, created_at: "2026-12-10T12:00:00.000Z" });
  lapso.add({ title: "Estudar inglês", date: TODAY, created_at: "2026-12-10T12:01:00.000Z" });
  const page = await open();
  const selected = page.getByRole("option", { selected: true });
  const first = (await selected.locator(".ti").textContent())!;

  // Arrasta do título do item selecionado até o outro, marcando texto pelo caminho.
  const from = await selected.locator(".ti").boundingBox();
  const to = await page.getByRole("option", { selected: false }).locator(".ti").boundingBox();
  await page.mouse.move(from!.x + 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + 30, to!.y + to!.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(selected.locator(".ti")).toHaveText(first);
  expect(await page.evaluate(() => window.getSelection()!.toString())).not.toBe("");

  await page.keyboard.press("Control+c");
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(lapso.called("plugin:clipboard-manager|write_text")).toHaveLength(0);
});

test("editando o título, Ctrl+C e Ctrl+V ficam com o campo", async ({ open, lapso }) => {
  lapso.add({ title: "Comprar ração", date: TODAY });
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("e");
  const field = page.getByRole("textbox", { name: "Título" });
  await expect(field).toBeFocused();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("End");
  await page.keyboard.press("Control+v");
  expect(lapso.called("plugin:clipboard-manager|write_text")).toHaveLength(0);
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("o menu do item abre no clique direito e pelo teclado, e anda com as setas", async ({ open, lapso }) => {
  lapso.add({ title: "Ligar pro banco", date: TODAY });
  const page = await open();
  const row = page.getByRole("option", { name: /Ligar pro banco/ });

  await row.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Copiar/ }).first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: /Copiar com data e hora/ })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("menuitem", { name: /Excluir/ })).toBeFocused();

  // A área abre numa segunda lista; Esc volta, e de novo fecha.
  await page.getByRole("menuitem", { name: "Área" }).click();
  await expect(page.getByRole("menu", { name: "Área" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Área" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Área" }).click();
  await page.getByRole("menuitemradio", { name: "Casa" }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => lapso.query("SELECT area FROM items")).toEqual([{ area: "casa" }]);

  await page.keyboard.press("Control+z");
  await expect.poll(() => lapso.query("SELECT area FROM items")).toEqual([{ area: null }]);

  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Concluir/ }).click();
  await expect.poll(() => lapso.query("SELECT status FROM items")).toEqual([{ status: "done" }]);
});
