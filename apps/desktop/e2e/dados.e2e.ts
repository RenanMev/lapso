import type { Page } from "@playwright/test";
import { expect, test, TODAY } from "./lapso";

async function settings(page: Page) {
  await page.keyboard.press("Control+,");
  return page.getByRole("dialog", { name: "Ajustes" }).getByRole("group", { name: "Seus dados" });
}

test("exportar sugere o nome com a data, conta os itens, e cancelar não mostra nada", async ({ open, lapso }) => {
  const page = await open();
  const data = await settings(page);
  await data.getByRole("button", { name: "Exportar" }).click();
  await expect.poll(() => lapso.called("export_items").map((c) => c.args.name)).toEqual([`lapso-backup-${TODAY}.json`]);
  await expect(data.getByRole("status")).toBeEmpty();
  await expect(data.getByRole("alert")).toHaveCount(0);

  lapso.backup.saved = 158;
  await data.getByRole("button", { name: "Exportar" }).click();
  await expect(data.getByRole("status")).toHaveText("158 itens salvos.");
});

test("importar mostra o resumo, espera a confirmação e atualiza a lista, tudo pelo teclado", async ({ open, lapso }) => {
  const page = await open();
  const data = await settings(page);
  lapso.backup.read = { added: 120, updated: 8, same: 30 };
  lapso.backup.imported = { added: 1, updated: 8, same: 30 };
  await data.getByRole("button", { name: "Importar" }).focus();
  await page.keyboard.press("Enter");
  await expect(data.getByRole("status")).toHaveText("120 itens novos, 8 atualizados, 30 sem mudança.");
  const join = data.getByRole("button", { name: "Juntar aos meus itens" });
  await expect(join).toBeFocused();
  // Inteiro à vista, e não atrás da barra de Salvar.
  await join.click({ trial: true, timeout: 2000 });
  const bar = (await page.locator(".dialog-actions").boundingBox())!;
  const button = (await join.boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(bar.y);
  expect(lapso.called("import_backup")).toEqual([]);

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(data.getByRole("status")).toBeEmpty();
  await expect(data.getByRole("button", { name: "Importar" })).toBeFocused();
  expect(lapso.called("import_backup")).toEqual([]);

  await page.keyboard.press("Enter");
  await expect(data.getByRole("button", { name: "Juntar aos meus itens" })).toBeFocused();
  lapso.add({ title: "Veio do outro computador", date: TODAY });
  await page.keyboard.press("Enter");
  await expect(data.getByRole("status")).toHaveText("Importado: 1 item novo, 8 atualizados, 30 sem mudança.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toContainText("Veio do outro computador");
});

test("sem novidade não pede confirmação, e um erro não deixa nada pendente", async ({ open, lapso }) => {
  const page = await open();
  const data = await settings(page);
  const pick = () => data.getByRole("button", { name: "Importar" }).click();
  lapso.backup.read = { added: 0, updated: 0, same: 30 };
  await pick();
  await expect(data.getByRole("status")).toHaveText("Tudo o que está nesse arquivo já está aqui.");
  await expect(data.getByRole("button", { name: "Juntar aos meus itens" })).toHaveCount(0);

  lapso.backup.read = "Este arquivo não é uma cópia válida do Lapso.";
  await pick();
  await expect(data.getByRole("alert")).toHaveText("Este arquivo não é uma cópia válida do Lapso.");
  await expect(data.getByRole("status")).toBeEmpty();

  lapso.backup.read = { added: 1, updated: 0, same: 0 };
  lapso.backup.imported = "Não foi possível importar. Nada mudou.";
  await pick();
  await data.getByRole("button", { name: "Juntar aos meus itens" }).click();
  await expect(data.getByRole("alert")).toHaveText("Não foi possível importar. Nada mudou.");
});
