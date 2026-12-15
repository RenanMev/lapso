import type { Page } from "@playwright/test";
import { expect, test, TODAY } from "./lapso";

const field = (page: Page) => page.getByRole("textbox", { name: "Texto da nota" });
const row = (page: Page, text: string) => page.getByRole("option").filter({ hasText: text });

test.beforeEach(({ lapso }) => {
  lapso.add({ id: "plantas", title: "Lista de plantas pra varanda", type: "note", area: "casa", created_at: "2026-12-10T12:12:00.000Z" });
  lapso.add({ id: "presente", title: "Presente pra mãe", type: "note", body: "Um livro\nou um vaso", created_at: "2026-12-08T12:00:00.000Z" });
});

async function notes(page: Page) {
  await page.getByRole("button", { name: "Notas" }).click();
  await expect(page.getByRole("option")).toHaveCount(2);
}

test("Enter abre a nota, o texto se salva sozinho e Esc volta à lista", async ({ open, lapso }) => {
  const body = () => lapso.query("SELECT body FROM items WHERE id = 'plantas'")[0]!.body;
  const page = await open();
  await notes(page);
  await expect(row(page, "Presente")).toContainText("Um livro");
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await expect(page.getByRole("complementary", { name: "Lista de plantas" })).toContainText("Nota · capturada em 10 dez, 09:12 · Casa");

  // As letras de atalho, como X e J, são só texto aqui.
  await page.keyboard.type("- jiboia\n- xaxim");
  await expect.poll(body).toBe("- jiboia\n- xaxim");
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await expect.poll(body).toBe("- jiboia\n- xaxim!");
  await expect(row(page, "plantas")).toContainText("- jiboia");

  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue("Um livro\nou um vaso");
});

test("Ctrl+Z desfaz a edição do texto de uma vez, e refazer traz de volta", async ({ open, lapso }) => {
  const body = () => lapso.query("SELECT body FROM items WHERE id = 'presente'")[0]!.body;
  const page = await open();
  await notes(page);
  await row(page, "Presente").click();
  await field(page).fill("Um livro");
  await page.waitForTimeout(600);
  await field(page).fill("Um livro de receitas");
  await page.keyboard.press("Escape");
  await expect.poll(body).toBe("Um livro de receitas");

  await page.keyboard.press("Control+z");
  await expect.poll(body).toBe("Um livro\nou um vaso");
  await expect(page.getByText("Desfeito: texto da nota")).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(body).toBe("Um livro de receitas");
});

test("concluir logo depois de escrever não perde o texto, nem ao desfazer", async ({ open, lapso }) => {
  const note = () => lapso.query("SELECT body, status FROM items WHERE id = 'plantas'")[0];
  const page = await open();
  await notes(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type("lavanda e alecrim");
  await page.keyboard.press("Escape");
  await page.keyboard.press("x");
  await expect.poll(note).toEqual({ body: "lavanda e alecrim", status: "done" });
  await page.keyboard.press("Control+z");
  await expect.poll(note).toEqual({ body: "lavanda e alecrim", status: "open" });
});

test("trocar de nota no meio da escrita grava cada texto no lugar certo", async ({ open, lapso }) => {
  const page = await open();
  await notes(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type("lavanda");
  await row(page, "Presente").click();
  await expect(field(page)).toHaveValue("Um livro\nou um vaso");
  await expect
    .poll(() => lapso.query("SELECT body FROM items ORDER BY id").map((r) => r.body))
    .toEqual(["lavanda", "Um livro\nou um vaso"]);
});

test("o texto aparece na busca e vai junto ao copiar", async ({ open, lapso }) => {
  lapso.add({ title: "Comprar pão", date: TODAY });
  const page = await open();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("vaso");
  await expect(page.locator("[cmdk-item] .ti")).toHaveText(["Presente pra mãe"]);
  await page.keyboard.press("Control+c");
  await expect.poll(() => lapso.clipboard).toBe("Presente pra mãe\nUm livro\nou um vaso");
  await page.keyboard.press("Tab");
  await page.getByRole("menuitem", { name: "Abrir a nota" }).click();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("Um livro\nou um vaso");
});
