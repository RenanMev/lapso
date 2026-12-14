import { expect, test, TODAY } from "./lapso";

test("? abre os atalhos, o filtro acha copiar, e Esc fecha", async ({ open, lapso }) => {
  lapso.add({ title: "Revisar a proposta", date: TODAY });
  const page = await open();

  await page.keyboard.press("Shift+?");
  const dialog = page.getByRole("dialog", { name: "Atalhos" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Ctrl Alt N".replace(/ /g, " + "));
  await page.getByRole("textbox", { name: "Filtrar atalhos" }).fill("copiar");
  await expect(dialog.locator("dt")).toHaveText(["Copiar", "Copiar com data e hora"]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press("Control+/");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");

  // Na paleta também.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Atalhos");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
});

test("? não abre enquanto se digita num campo", async ({ open, lapso }) => {
  lapso.add({ title: "Revisar a proposta", date: TODAY });
  const page = await open();
  await page.keyboard.press("e");
  await page.keyboard.press("End");
  await page.keyboard.type(" ?");
  await expect(page.getByRole("textbox", { name: "Título" })).toHaveValue("Revisar a proposta ?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Ctrl+N captura, Ctrl+F busca, Home e End vão ao topo e ao fim", async ({ open, lapso }) => {
  for (const [n, title] of ["Primeiro", "Segundo", "Terceiro"].entries()) {
    lapso.add({ title, date: TODAY, created_at: `2026-12-10T12:0${n}:00.000Z` });
  }
  const page = await open();
  const selected = page.getByRole("option", { selected: true });

  await page.keyboard.press("End");
  await expect(selected).toContainText("Terceiro");
  await page.keyboard.press("Home");
  await expect(selected).toContainText("Primeiro");

  await page.keyboard.press("Control+n");
  expect(lapso.called("show_capture")).toHaveLength(1);

  await page.keyboard.press("Control+f");
  await expect(page.getByPlaceholder("Digite um comando ou busque…")).toBeFocused();
});

test("Alt+1 filtra por Trabalho e Esc tira o filtro", async ({ open, lapso }) => {
  lapso.add({ title: "Revisar a proposta", date: TODAY, area: "trabalho" });
  lapso.add({ title: "Comprar ração", date: TODAY, area: "casa" });
  const page = await open();
  const rows = page.getByRole("option");
  await expect(rows).toHaveCount(2);

  await page.keyboard.press("Alt+1");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Revisar a proposta");
  await expect(page.locator(".mh .sub")).toContainText("trabalho");

  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(2);
});

test("Ctrl+Shift+Z refaz, e uma ação nova limpa o que havia para refazer", async ({ open, lapso }) => {
  lapso.add({ title: "Responder o e-mail", date: TODAY });
  const page = await open();
  const status = () => lapso.query("SELECT status FROM items");

  await page.keyboard.press("x");
  await expect.poll(status).toEqual([{ status: "done" }]);
  await page.keyboard.press("Control+z");
  await expect.poll(status).toEqual([{ status: "open" }]);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(status).toEqual([{ status: "done" }]);
  await expect(page.getByRole("status")).toContainText("Refeito: concluído");

  await page.keyboard.press("Control+z");
  await expect.poll(status).toEqual([{ status: "open" }]);
  await expect(page.getByRole("option", { selected: true })).toContainText("Responder o e-mail");
  await page.keyboard.press("d");
  await expect(page.getByRole("status")).toContainText("Adiado");
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByRole("status")).toContainText("Nada pra refazer");
});

test("a barra de baixo muda no Inbox", async ({ open, lapso }) => {
  lapso.add({ title: "Renovar a CNH", in_inbox: 1 });
  const page = await open();
  const bar = page.locator("footer.status");
  await expect(bar).toContainText("? atalhos");
  await expect(bar).toContainText("capturar");
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(bar).toContainText("1-4 escolher");
  await expect(bar).toContainText("↵ aceitar");
  await expect(bar).toContainText("⌫ descartar");
});
