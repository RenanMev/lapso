import type { Page } from "@playwright/test";
import { expect, test, TODAY } from "./lapso";

const done = (day: string) => ({ status: "done", date: day, completed_at: `${day}T15:00:00.000Z` });
const status = "SELECT status FROM items WHERE title LIKE '%condomínio'";

async function find(page: Page, text: string) {
  await page.keyboard.press("Control+f");
  await page.keyboard.type(text);
}
const results = (page: Page) => page.locator("[cmdk-item] .ti");

test.beforeEach(({ lapso }) => {
  lapso.add({ title: "Pagar o boleto da internet", date: TODAY, time: "19:00" });
  lapso.add({ title: "Pagar o boleto do condomínio", ...done("2026-12-02") });
  lapso.add({ title: "Boleto errado", status: "discarded", date: TODAY });
  lapso.add({ title: "Débito automático nos boletos", type: "note" });
});

test("acha abertos e concluídos, e os filtros mostram só o que pedem", async ({ open }) => {
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await find(page, "boleto");
  await expect(results(page)).toHaveText(["Pagar o boleto da internet", "Débito automático nos boletos", "Pagar o boleto do condomínio"]);
  await expect(page.locator(".pal")).toContainText("hoje 19:00");
  await expect(page.locator(".pal")).toContainText("concluída 2 dez");

  await page.keyboard.press("Alt+3");
  await expect(results(page)).toHaveText(["Pagar o boleto do condomínio"]);
  await page.getByRole("button", { name: "Incluir descartados" }).click();
  await expect(results(page)).toHaveText(["Pagar o boleto do condomínio", "Boleto errado"]);
  await page.keyboard.press("Alt+4");
  await expect(results(page)).toHaveText(["Débito automático nos boletos"]);
  await page.getByRole("button", { name: "Abertos" }).click();
  await expect(results(page)).toHaveCount(2);
});

test("Ctrl+Enter reabre, Ctrl+C copia, e a busca continua aberta", async ({ open, lapso }) => {
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await find(page, "condominio");
  await expect(results(page)).toHaveCount(1);
  await page.keyboard.press("Control+c");
  await expect.poll(() => lapso.clipboard).toBe("Pagar o boleto do condomínio");
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => lapso.query(status)).toEqual([{ status: "open" }]);
  await expect(page.locator(".pal-foot")).toContainText("concluir");
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => lapso.query(status)).toEqual([{ status: "done" }]);
});

test("Enter abre um concluído antigo em Hoje, já selecionado", async ({ open }) => {
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await find(page, "condominio");
  await expect(results(page)).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.locator(".pal")).toHaveCount(0);
  await expect(page.getByRole("option", { selected: true })).toContainText("Pagar o boleto do condomínio");
});

test("Tab mostra as ações do item, Esc volta para a busca, e editar leva até ele", async ({ open, lapso }) => {
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await find(page, "internet");
  await expect(results(page)).toHaveCount(1);
  await page.keyboard.press("Tab");
  const menu = page.getByRole("menu", { name: "Ações de “Pagar o boleto da internet”" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.getByPlaceholder("Digite um comando ou busque…")).toBeFocused();

  await page.keyboard.press("Tab");
  await menu.getByRole("menuitem", { name: "Área" }).click();
  await page.getByRole("menuitemradio", { name: "Casa" }).click();
  await expect.poll(() => lapso.query("SELECT area FROM items WHERE title LIKE '%internet'")).toEqual([{ area: "casa" }]);
  await expect(page.locator(".pal")).toBeVisible();

  await page.keyboard.press("Tab");
  await menu.getByRole("menuitem", { name: "Editar" }).click();
  await expect(page.locator(".pal")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Título" })).toBeFocused();
});

test("um descartado só pode ser copiado ou reaberto", async ({ open, lapso }) => {
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await find(page, "errado");
  await page.keyboard.press("Alt+3");
  await page.keyboard.press("Alt+5");
  await expect(results(page)).toHaveText(["Boleto errado"]);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText([/^Copiar/, /^Copiar com data/, /^Reabrir/]);
  await page.getByRole("menuitem", { name: "Reabrir" }).click();
  await expect.poll(() => lapso.query("SELECT status FROM items WHERE title = 'Boleto errado'")).toEqual([{ status: "open" }]);
});

test("com mil itens, a busca responde na hora", async ({ open, lapso }) => {
  for (let n = 0; n < 1000; n++) lapso.add({ title: `Relatório ${n}`, ...done("2026-11-20") });
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("relatorio");
  await expect(page.locator(".pal")).toContainText("Mais 950");
  await expect(results(page)).toHaveCount(50);
  // Da tecla até a tela pronta.
  const ms = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>("[cmdk-input]")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const from = performance.timeOrigin + performance.now();
    set.call(input, "relatorio 99");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    while (document.querySelectorAll("[cmdk-item] .ti").length !== 19) await new Promise((r) => queueMicrotask(() => r(null)));
    return performance.timeOrigin + performance.now() - from;
  });
  expect(ms).toBeLessThan(500);
});
