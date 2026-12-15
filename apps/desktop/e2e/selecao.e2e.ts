import { expect, freeze, test, TODAY } from "./lapso";

const TITLES = ["Primeiro", "Segundo", "Terceiro", "Quarto"];
const at = (n: number) => `2026-12-10T12:0${n}:00.000Z`;

test.beforeEach(({ lapso }) => {
  for (const [n, title] of TITLES.entries()) lapso.add({ title, date: TODAY, created_at: at(n) });
});

test("Shift+J seleciona três, D adia os três com um só aviso, e um Ctrl+Z volta", async ({ open, lapso }) => {
  const page = await open();
  const dates = () => lapso.query("SELECT date FROM items ORDER BY created_at").map((r) => r.date);
  const bar = page.getByRole("toolbar", { name: "Ações para os selecionados" });

  await expect(page.getByRole("option")).toHaveCount(4);
  await expect(bar).toHaveCount(0);
  await page.keyboard.press("Shift+j");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(bar).toContainText("3 selecionados");
  await expect(page.getByRole("option", { selected: true })).toHaveCount(3);
  await freeze(page);

  await page.keyboard.press("d");
  await expect(page.locator(".toast")).toContainText("3 itens adiados pra amanhã");
  await expect(bar).toHaveCount(0);
  expect(dates()).toEqual(["2026-12-11", "2026-12-11", "2026-12-11", TODAY]);
  await expect(page.getByRole("option", { selected: true })).toContainText("Quarto");

  await page.keyboard.press("Control+z");
  await expect.poll(dates).toEqual([TODAY, TODAY, TODAY, TODAY]);
});

test("Espaço marca itens salteados, Excluir leva ao que sobrou, e Esc só limpa", async ({ open, lapso }) => {
  const page = await open();
  const option = page.getByRole("option");
  await expect(option).toHaveCount(4);

  await page.keyboard.press("Space");
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  await page.keyboard.press("Space");
  await expect(page.getByRole("option", { selected: true }).locator(".ti")).toHaveText(["Primeiro", "Terceiro"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  expect(lapso.query("SELECT id FROM items WHERE status <> 'open'")).toEqual([]);

  // O item atual continua sendo o terceiro.
  await page.keyboard.press("Space");
  await page.keyboard.press("k");
  await page.keyboard.press("Space");
  await page.keyboard.press("Delete");
  await expect(option).toHaveCount(2);
  await expect(page.getByRole("option", { selected: true })).toContainText("Quarto");
});

test("Ctrl+A pega a seção toda, copia um por linha, e a seleção não passa para outra tela", async ({ open, lapso }) => {
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(4);
  await page.keyboard.press("Control+a");
  await expect(page.getByRole("toolbar")).toContainText("4 selecionados");
  await page.keyboard.press("Control+c");
  await expect.poll(() => lapso.clipboard).toBe(TITLES.join("\n"));

  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await page.keyboard.press("g");
  await page.keyboard.press("h");
  await expect(page.getByRole("option")).toHaveCount(4);
  await expect(page.getByRole("toolbar")).toHaveCount(0);
});

test("com o mouse: Ctrl+clique, Shift+clique, a barra e o menu agem em todos", async ({ open, lapso }) => {
  const page = await open();
  const row = (title: string) => page.getByRole("option").filter({ hasText: title }).locator(".ti");
  const areas = () => lapso.query("SELECT area FROM items ORDER BY created_at").map((r) => r.area);

  await row("Segundo").click();
  await row("Quarto").click({ modifiers: ["Shift"] });
  await expect(page.getByRole("toolbar")).toContainText("3 selecionados");
  await row("Terceiro").click({ modifiers: ["ControlOrMeta"] });
  await expect(page.getByRole("toolbar")).toContainText("2 selecionados");

  await page.getByRole("toolbar").getByRole("button", { name: "Área" }).click();
  await page.getByRole("menuitemradio", { name: "Casa" }).click();
  await expect.poll(areas).toEqual([null, "casa", null, "casa"]);
  // A mudança deixa os itens na tela, e a seleção continua.
  await row("Segundo").click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Ações de 2 itens" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Editar" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Concluir" }).click();
  await expect(page.locator(".toast")).toContainText("2 itens concluídos");

  await row("Primeiro").click();
  await expect(page.getByRole("toolbar")).toHaveCount(0);
});

test("no Inbox, a seleção troca as sugestões pela barra", async ({ open, lapso }) => {
  lapso.add({ title: "Solto um", in_inbox: 1 });
  lapso.add({ title: "Solto dois", in_inbox: 1 });
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(4);
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(page.locator(".decide")).toBeVisible();
  await page.keyboard.press("Control+a");
  await expect(page.locator(".decide")).toHaveCount(0);
  await page.keyboard.press("1");
  await page.keyboard.press("Enter");
  expect(lapso.query("SELECT id FROM items WHERE in_inbox = 1")).toHaveLength(2);
  await page.keyboard.press("Backspace");
  await expect(page.locator(".toast")).toContainText("2 itens descartados");
});
