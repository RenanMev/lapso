import { expect, test, TODAY } from "./lapso";

const status = "SELECT status FROM items";

test("concluir com X e desfazer com Ctrl+Z", async ({ open, lapso }) => {
  lapso.add({ title: "Responder o e-mail", date: TODAY });
  const page = await open();

  await page.keyboard.press("x");
  await expect(page.getByRole("status")).toContainText("Concluído");
  expect(lapso.query(status)).toEqual([{ status: "done" }]);

  await page.keyboard.press("Control+z");
  await expect(page.getByRole("status")).toContainText("Desfeito");
  expect(lapso.query(status)).toEqual([{ status: "open" }]);
});

test("aceitar um item do Inbox leva para hoje", async ({ open, lapso }) => {
  lapso.add({ title: "Renovar a CNH", in_inbox: 1 });
  const page = await open();
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(page.getByRole("listbox")).toContainText("Renovar a CNH");
  await page.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT in_inbox, date FROM items")).toEqual([{ in_inbox: 0, date: TODAY }]);
});

test("Planejar o dia dá horário ao que foi marcado", async ({ open, lapso }) => {
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "14:30", duration_min: 60 });
  lapso.add({ title: "Estudar inglês", date: TODAY, duration_min: 60 });
  lapso.add({ title: "Arrumar a casa inteira", date: TODAY, duration_min: 600 });
  const page = await open();

  await page.keyboard.press("p");
  await page.getByRole("button", { name: "Estudar inglês" }).click();
  await expect(page.getByRole("status")).toContainText("Cabe com folga");
  await page.getByRole("button", { name: "Arrumar a casa inteira" }).click();
  await expect(page.getByRole("status")).toContainText("1 item não cabe hoje");
  await page.getByRole("button", { name: "Começar o dia" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  expect(lapso.query("SELECT title, time FROM items ORDER BY time")).toEqual([
    { title: "Arrumar a casa inteira", time: null },
    { title: "Call com o cliente", time: "14:30" },
    { title: "Estudar inglês", time: "15:30" },
  ]);
});
