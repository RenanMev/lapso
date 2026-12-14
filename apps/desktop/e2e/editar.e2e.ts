import { expect, test, TODAY } from "./lapso";

const TOMORROW = "2026-12-11";

test("editar entende data e hora, mostra o que entendeu, e Ctrl+Z desfaz", async ({ open, lapso }) => {
  lapso.add({ title: "Comprar ração", in_inbox: 1 });
  const page = await open();
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(page.getByRole("option", { selected: true })).toContainText("Comprar ração");

  await page.keyboard.press("e");
  const field = page.getByRole("textbox", { name: "Título" });
  await field.fill("comprar ração amanhã 9h");
  await expect(page.locator(".understood")).toContainText("Tarefa · amanhã · 09:00 → Próximos");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => lapso.query("SELECT title, date, time, in_inbox FROM items"))
    .toEqual([{ title: "Comprar ração", date: TOMORROW, time: "09:00", in_inbox: 0 }]);

  await page.keyboard.press("Control+z");
  await expect
    .poll(() => lapso.query("SELECT title, date, time, in_inbox FROM items"))
    .toEqual([{ title: "Comprar ração", date: null, time: null, in_inbox: 1 }]);
});

test("Ctrl+Enter grava o texto como título, e texto sem data mantém o dia", async ({ open, lapso }) => {
  lapso.add({ title: "Dentista", type: "event", date: TODAY, time: "15:00" });
  const page = await open();

  await page.keyboard.press("e");
  await page.getByRole("textbox", { name: "Título" }).fill("Dentista amanhã 9h");
  await page.keyboard.press("Control+Enter");
  await expect
    .poll(() => lapso.query("SELECT title, date, time FROM items"))
    .toEqual([{ title: "Dentista amanhã 9h", date: TODAY, time: "15:00" }]);

  await page.keyboard.press("e");
  await page.getByRole("textbox", { name: "Título" }).fill("Dentista com a Dra. Ana");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => lapso.query("SELECT title, date, time FROM items"))
    .toEqual([{ title: "Dentista com a Dra. Ana", date: TODAY, time: "15:00" }]);
});

test("H, O, A, U e Y abrem o seletor certo, e Esc fecha sem mudar nada", async ({ open, lapso }) => {
  lapso.add({ title: "Revisar a proposta", date: TODAY });
  const page = await open();
  const before = lapso.query("SELECT * FROM items");

  for (const [key, name] of [["h", "Hora"], ["o", "Outro dia"], ["a", "Área"], ["u", "Duração"], ["y", "Tipo"]]) {
    await page.keyboard.press(key!);
    await expect(page.getByRole("menu", { name })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
  expect(lapso.query("SELECT * FROM items")).toEqual(before);

  await page.keyboard.press("h");
  await page.keyboard.type("banana");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Hora" })).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("textbox", { name: "Hora" }).fill("16h30");
  await page.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT time FROM items")).toEqual([{ time: "16:30" }]);

  await page.keyboard.press("u");
  await page.keyboard.type("1h30");
  await page.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT duration_min FROM items")).toEqual([{ duration_min: 90 }]);

  await page.keyboard.press("y");
  await page.getByRole("menuitemradio", { name: "Evento" }).click();
  await expect.poll(() => lapso.query("SELECT type FROM items")).toEqual([{ type: "event" }]);

  await page.keyboard.press("o");
  await page.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT date FROM items")).toEqual([{ date: TOMORROW }]);
});

test("G H vai para Hoje sem abrir a hora", async ({ open, lapso }) => {
  lapso.add({ title: "Revisar a proposta", date: TODAY });
  const page = await open();
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inbox");
  await page.keyboard.press("g");
  await page.keyboard.press("h");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // G P também não abre o Planejar por cima de Próximos.
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Próximos");
});

test("clique duplo no título edita, e clique simples só seleciona", async ({ open, lapso }) => {
  lapso.add({ title: "Pagar o boleto", date: TODAY, created_at: "2026-12-10T12:00:00.000Z" });
  lapso.add({ title: "Estudar inglês", date: TODAY, created_at: "2026-12-10T12:01:00.000Z" });
  const page = await open();
  const other = page.getByRole("option", { selected: false });
  const title = (await other.locator(".ti").textContent())!;

  await other.locator(".ti").click();
  await expect(page.getByRole("option", { selected: true })).toContainText(title);
  await expect(page.getByRole("textbox", { name: "Título" })).toHaveCount(0);

  await page.getByRole("option", { selected: true }).locator(".ti").dblclick();
  await expect(page.getByRole("textbox", { name: "Título" })).toHaveValue(title);
});
