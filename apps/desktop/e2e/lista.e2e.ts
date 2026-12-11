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

test("o que ficou pra trás tem três saídas, e todas desfazem", async ({ open, lapso }) => {
  lapso.add({ title: "Ligar para o fornecedor", date: "2026-12-08", time: "09:00" });
  const item = () => lapso.query("SELECT date, time, status FROM items")[0];
  const before = item();
  const page = await open();
  const row = page.getByRole("option", { name: "Ligar para o fornecedor" });

  const exits: Array<[() => Promise<void>, object]> = [
    [() => row.getByRole("button", { name: "Fazer hoje" }).click(), { date: TODAY, time: null, status: "open" }],
    [
      async () => {
        await row.getByRole("button", { name: "Outro dia" }).click();
        await page.getByRole("button", { name: "sáb 12" }).click();
      },
      { date: "2026-12-12", time: "09:00", status: "open" },
    ],
    [() => row.getByRole("button", { name: "Deixar pra lá" }).click(), { ...before, status: "discarded" }],
  ];
  for (const [leave, after] of exits) {
    await leave();
    await expect.poll(item).toEqual(after);
    await page.keyboard.press("Control+z");
    await expect.poll(item).toEqual(before);
    await expect(row).toBeVisible();
  }
});

test("a linha do tempo não cobre itens e some na janela estreita", async ({ open, lapso }) => {
  for (const title of ["Call com o cliente", "Reunião do condomínio"]) {
    lapso.add({ title, type: "event", date: TODAY, time: "16:30" });
  }
  const page = await open();
  const timeline = page.getByRole("complementary", { name: "Linha do tempo" });
  const a = (await timeline.getByTitle("16:30 Call com o cliente").boundingBox())!;
  const b = (await timeline.getByTitle("16:30 Reunião do condomínio").boundingBox())!;
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);

  await page.setViewportSize({ width: 720, height: 480 });
  await expect(timeline).toBeHidden();
});
