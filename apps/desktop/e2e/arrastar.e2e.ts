import type { Locator, Page } from "@playwright/test";
import { expect, freeze, test, TODAY } from "./lapso";

const FRI = "2026-12-11";
const SAT = "2026-12-12";

async function grab(page: Page, from: Locator) {
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
}

async function over(page: Page, to: Locator, y = 0.5) {
  const box = (await to.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * y, { steps: 6 });
}

const upcoming = async (page: Page, count: number) => {
  await page.getByRole("button", { name: "Próximos" }).click();
  await expect(page.getByRole("option")).toHaveCount(count);
};

test("arrastar para outro dia muda a data e as barras, e Ctrl+Z desfaz", async ({ open, lapso }) => {
  lapso.add({ title: "Relatório mensal", date: FRI, duration_min: 90 });
  lapso.add({ title: "Lavar o carro", date: SAT, duration_min: 60 });
  const page = await open();
  await upcoming(page, 2);
  const fri = page.getByRole("group", { name: "sexta, 11 dez" });
  const sat = page.getByRole("group", { name: "sábado, 12 dez" });
  const date = () => lapso.query("SELECT date FROM items WHERE title = 'Relatório mensal'")[0]!.date;

  // Esc e soltar fora cancelam.
  await grab(page, page.getByText("Relatório mensal"));
  await over(page, sat);
  await expect(sat).toContainText("1h → 2h30");
  await expect(sat).toContainText("Soltar aqui");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Soltar aqui")).toHaveCount(0);
  await page.mouse.up();
  await grab(page, page.getByText("Relatório mensal"));
  await over(page, sat);
  await over(page, page.getByRole("heading", { level: 1 }));
  await page.mouse.up();
  expect(date()).toBe(FRI);

  await grab(page, page.getByText("Relatório mensal"));
  await over(page, sat);
  await page.mouse.up();
  await expect.poll(date).toBe(SAT);
  await expect(sat.locator(".week-day")).toContainText("2h30");
  await expect(fri.locator(".week-day")).toContainText("livre");
  await page.keyboard.press("Control+z");
  await expect.poll(date).toBe(FRI);
});

test("arrastar um item da seleção leva todos", async ({ open, lapso }) => {
  for (const title of ["Um", "Dois", "Três"]) lapso.add({ title, date: FRI });
  const page = await open();
  await upcoming(page, 3);
  await page.keyboard.press("Control+a");
  await grab(page, page.getByText("Dois"));
  await over(page, page.getByRole("group", { name: "segunda, 14 dez" }));
  await expect(page.locator(".drag-ghost")).toHaveText("3 itens");
  await page.mouse.up();
  await expect.poll(() => lapso.query("SELECT DISTINCT date FROM items")).toEqual([{ date: "2026-12-14" }]);
  await expect(page.locator(".toast")).toContainText("3 itens movidos para segunda");

  // Um clique sem arrastar fica só com o item.
  await page.getByText("Dois").click();
  await expect(page.getByRole("toolbar")).toHaveCount(0);
});

test("na linha do tempo, arrastar muda a hora e leva o que vem depois", async ({ open, lapso }) => {
  lapso.add({ id: "call", title: "Call com o cliente", type: "event", date: TODAY, time: "16:30", duration_min: 60 });
  lapso.add({ title: "Ligar pro banco", date: TODAY, time: "17:45", after_id: "call" });
  lapso.add({ title: "Estudar inglês", date: TODAY, duration_min: 45 });
  const page = await open();
  const line = page.getByRole("complementary", { name: "Linha do tempo" });
  const times = () => lapso.query("SELECT time FROM items ORDER BY title").map((r) => r.time);
  const block = line.locator(".tl-item", { hasText: "Call com o cliente" });
  await expect(block).toBeVisible();

  await grab(page, block);
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2 + 26, { steps: 5 }); // meia hora
  await expect(line.locator(".tl-drop")).toContainText("17:00");
  await page.mouse.up();
  await expect.poll(times).toEqual(["17:00", null, "18:15"]);
  await page.keyboard.press("Control+z");
  await expect.poll(times).toEqual(["16:30", null, "17:45"]);

  // Da lista, uma tarefa sem horário entra onde for solta.
  await grab(page, page.getByRole("option").getByText("Estudar inglês"));
  await over(page, line.locator(".tl-free").first());
  const time = (await line.locator(".tl-drop small").textContent())!;
  expect(time).toMatch(/^1[45]:(00|15|30|45)$/);
  await page.mouse.up();
  await expect.poll(times).toEqual(["16:30", time, "17:45"]);
});

test("Alt com as setas passa para o dia ao lado", async ({ open, lapso }) => {
  lapso.add({ title: "Relatório mensal", date: FRI });
  const page = await open();
  await upcoming(page, 1);
  const date = () => lapso.query("SELECT date FROM items")[0]!.date;
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(date).toBe(SAT);
  await expect(page.getByRole("group", { name: "sábado, 12 dez" }).getByRole("option", { selected: true })).toBeVisible();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(date).toBe(FRI);
  await expect(page.getByRole("group", { name: "sexta, 11 dez" }).getByRole("option")).toBeVisible();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(date).toBe(TODAY);

  await page.keyboard.press("g");
  await page.keyboard.press("h");
  await expect(page.getByRole("option")).toHaveCount(1);
  await freeze(page);
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(page.locator(".toast")).toContainText("antes de hoje");
  expect(date()).toBe(TODAY);
});
