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

test("o Inbox se esvazia com uma tecla por item, e cada decisão desfaz", async ({ open, lapso }) => {
  lapso.add({ title: "Marcar o dentista", in_inbox: 1, created_at: "2026-12-10T12:03:00.000Z" });
  lapso.add({ title: "Ler o contrato", in_inbox: 1, created_at: "2026-12-10T12:02:00.000Z" });
  lapso.add({ title: "Ideia solta", in_inbox: 1, created_at: "2026-12-10T12:01:00.000Z" });
  const left = () => lapso.query("SELECT title FROM items WHERE in_inbox = 1 AND status = 'open'").length;
  const page = await open();
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  const selected = page.getByRole("option", { selected: true });

  await expect(selected).toContainText("Marcar o dentista");
  await expect(selected).toContainText("sem data");
  await page.keyboard.press("3");
  await expect(selected).toContainText("Ler o contrato");
  await selected.getByRole("button", { name: "Sábado" }).click();
  await expect(selected).toContainText("Ideia solta");
  await page.keyboard.press("Backspace");
  await expect(page.getByText("Inbox zerado")).toBeVisible();
  expect(lapso.query("SELECT title, date, status FROM items ORDER BY created_at DESC")).toEqual([
    { title: "Marcar o dentista", date: "2026-12-11", status: "open" },
    { title: "Ler o contrato", date: "2026-12-12", status: "open" },
    { title: "Ideia solta", date: null, status: "discarded" },
  ]);

  for (const expected of [1, 2, 3]) {
    await page.keyboard.press("Control+z");
    await expect.poll(left).toBe(expected);
  }
  expect(lapso.query("SELECT DISTINCT date FROM items")).toEqual([{ date: null }]);
});

test("Planejar o dia dá horário ao que foi marcado", async ({ open, lapso }) => {
  lapso.add({ title: "Call com o cliente", type: "event", date: TODAY, time: "14:30", duration_min: 60 });
  lapso.add({ title: "Estudar inglês", date: TODAY, duration_min: 60 });
  lapso.add({ title: "Arrumar a casa inteira", date: TODAY, duration_min: 600 });
  const page = await open();

  await page.keyboard.press("p");
  const study = page.getByRole("button", { name: "Estudar inglês" });
  await expect(study).toHaveAttribute("aria-pressed", "true");
  await study.click();
  await expect(study).toHaveAttribute("aria-pressed", "false");
  await study.click();
  expect(lapso.query("SELECT title FROM items WHERE time IS NOT NULL")).toHaveLength(1);
  await expect(page.getByRole("status")).toContainText("Cabe com folga");
  await page.getByRole("button", { name: "Arrumar a casa inteira" }).click();
  await expect(page.getByRole("status")).toContainText("1 item não cabe hoje");
  await page.getByRole("button", { name: "Começar o dia" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  expect(lapso.query("SELECT title, time FROM items ORDER BY time")).toEqual([
    { title: "Arrumar a casa inteira", time: null },
    { title: "Call com o cliente", time: "14:30" },
    { title: "Estudar inglês", time: "15:45" },
  ]);
});

test("Planejar usa o tempo que a tarefa costuma levar", async ({ open, lapso }) => {
  for (const day of ["01", "02"])
    lapso.add({ title: "estudar ingles", status: "done", spent_sec: 3000, completed_at: `2026-12-${day}T12:00:00.000Z` });
  lapso.add({ title: "Estudar inglês", date: TODAY });
  const page = await open();
  await page.keyboard.press("p");
  await expect(page.getByRole("button", { name: "Estudar inglês" })).toContainText(/costuma levar.*50 min/);
  await page.getByRole("button", { name: "Começar o dia" }).click();
  const item = () => lapso.query("SELECT time, duration_min FROM items WHERE status = 'open'")[0];
  await expect.poll(item).toEqual({ time: "14:30", duration_min: 50 });
  await page.keyboard.press("Control+z");
  await expect.poll(item).toEqual({ time: null, duration_min: null });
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

test("Próximos mostra o dia cheio e sugere passar uma tarefa adiante", async ({ open, lapso }) => {
  lapso.add({ title: "Evento longo", type: "event", date: "2026-12-11", time: "08:00", duration_min: 480 });
  lapso.add({ title: "Organizar as fotos", date: "2026-12-11" });
  lapso.add({ title: "Viagem em janeiro", type: "event", date: "2027-01-20", time: "10:00" });
  const date = () => lapso.query("SELECT date FROM items WHERE title = 'Organizar as fotos'")[0]!.date;
  const page = await open();
  await page.keyboard.press("g");
  await page.keyboard.press("p");

  const friday = page.getByRole("group", { name: "sexta, 11 dez" });
  await expect(friday).toContainText("8h30");
  await page.getByRole("button", { name: "Passar pra sábado" }).click();
  await expect.poll(date).toBe("2026-12-12");
  await expect(page.getByRole("group", { name: "sábado, 12 dez" })).toContainText("Organizar as fotos");
  await expect(page.getByRole("button", { name: "Deixar assim" })).toBeHidden();

  await page.keyboard.press("Control+z");
  await expect.poll(date).toBe("2026-12-11");
  await page.getByRole("button", { name: "Deixar assim" }).click();
  await expect(page.getByRole("button", { name: "Deixar assim" })).toBeHidden();
  expect(date()).toBe("2026-12-11");

  await page.keyboard.press("Control+k");
  await page.keyboard.type("Viagem em janeiro");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "quarta, 20 jan 2027" })).toContainText("Aberto pela busca");
  await expect(page.getByRole("option", { selected: true })).toContainText("Viagem em janeiro");
  await expect(page.getByRole("option", { selected: true })).toBeInViewport();
});

test("encaixar depois de um evento, e acompanhar quando ele muda", async ({ open, lapso }) => {
  lapso.add({ id: "call", title: "Call com o cliente", type: "event", date: TODAY, time: "16:00", duration_min: 60 });
  lapso.add({ title: "Ligar pro banco", date: TODAY });
  lapso.add({ title: "Pagar o boleto", date: TODAY });
  const row = (title: string) => lapso.query(`SELECT date, time, moment, after_id FROM items WHERE title = '${title}'`)[0];
  const page = await open();
  await page.keyboard.press("p");
  const choose = async (task: string, when: string) => {
    await page.locator(".plan-item", { hasText: task }).getByRole("button", { name: "Quando der", exact: true }).click();
    await page.getByRole("group", { name: `Quando fazer ${task}` }).getByRole("button", { name: when }).click();
  };
  await choose("Ligar pro banco", "Depois de Call com o cliente");
  await choose("Pagar o boleto", "Depois do almoço");
  await page.getByRole("button", { name: "Começar o dia" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoje");
  await expect.poll(() => row("Ligar pro banco")).toEqual({ date: TODAY, time: "17:15", moment: "depois de Call com o cliente", after_id: "call" });
  expect(row("Pagar o boleto")).toEqual({ date: TODAY, time: null, moment: "depois do almoço", after_id: null });
  await expect(page.getByText("depois do almoço")).toBeVisible();

  await page.getByText("Call com o cliente", { exact: true }).click();
  await page.keyboard.press("d");
  await expect.poll(() => row("Ligar pro banco")).toMatchObject({ date: "2026-12-11", time: "17:15", after_id: "call" });
  await page.keyboard.press("Control+z");
  await expect.poll(() => row("Ligar pro banco")).toMatchObject({ date: TODAY, time: "17:15" });

  await page.getByText("Ligar pro banco", { exact: true }).click();
  await page.keyboard.press("d");
  await expect.poll(() => row("Ligar pro banco")).toEqual({ date: "2026-12-11", time: "17:15", moment: null, after_id: null });
});

test("passar o mouse não muda o item em que os atalhos agem", async ({ open, lapso }) => {
  lapso.add({ title: "Pagar o boleto", date: TODAY });
  lapso.add({ title: "Estudar inglês", date: TODAY });
  const page = await open();
  const rows = page.getByRole("option");
  const selected = page.getByRole("option", { selected: true });
  await expect(rows).toHaveCount(2);

  await page.keyboard.press("j");
  const chosen = (await selected.locator(".ti").textContent())!;
  const passing = rows.filter({ hasNotText: chosen });
  await passing.hover();
  await passing.hover({ position: { x: 60, y: 12 } });
  await expect(selected).toContainText(chosen);

  await page.keyboard.press("x");
  await expect.poll(() => lapso.query("SELECT title FROM items WHERE status = 'done'")).toEqual([{ title: chosen }]);

  await passing.click();
  await expect(passing).toHaveAttribute("aria-selected", "true");
});
