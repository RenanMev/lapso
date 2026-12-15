import { aiAnswer, emit, expect, freeze, test } from "./lapso";

const AI = { ai_provider: "openai", ai_model: "gpt-6-luna", ai_url: "https://api.openai.com/v1" };
const AUDIO = { audio_provider: "openai", audio_model: "gpt-4o-mini-transcribe", audio_url: "https://api.openai.com/v1" };
const said = (text: string) => ({ status: 200, body: JSON.stringify({ text }) });

test("o que se escreve aparece na janela principal", async ({ open, lapso }) => {
  const main = await open();
  const bar = await open("capture");

  await bar.getByLabel("Capturar").fill("reunião com a Ana amanhã às 15h");
  await expect(bar.locator(".card")).toContainText("15:00");
  await freeze(bar);
  await bar.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toContainText("Próximos");
  await bar.clock.resume();
  await expect.poll(() => lapso.called("hide_capture").length).toBe(1);

  await main.keyboard.press("g");
  await main.keyboard.press("p");
  await expect(main.getByRole("listbox")).toContainText("15:00");
  expect(lapso.query("SELECT type, date, time, ai_status FROM items")).toEqual([
    { type: "event", date: "2026-12-11", time: "15:00", ai_status: "skipped" },
  ]);
});

test("Ctrl+Enter guarda o texto inteiro no Inbox", async ({ open, lapso }) => {
  const main = await open();
  const bar = await open("capture");

  await bar.getByLabel("Capturar").fill("reunião amanhã às 15h");
  await freeze(bar);
  await bar.keyboard.press("Control+Enter");
  await expect(bar.getByRole("status")).toContainText("Salvo no Inbox");
  await bar.clock.resume();

  await main.keyboard.press("g");
  await main.keyboard.press("i");
  await expect(main.getByRole("listbox")).toContainText("reunião amanhã às 15h");
  expect(lapso.query("SELECT date, in_inbox FROM items")).toEqual([{ date: null, in_inbox: 1 }]);
});

test("Esc fecha a barra sem salvar", async ({ open, lapso }) => {
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("comprar pão");
  await bar.keyboard.press("Escape");
  await expect(bar.getByLabel("Capturar")).toHaveValue("");
  expect(lapso.called("hide_capture")).toHaveLength(1);
  expect(lapso.query("SELECT * FROM items")).toEqual([]);
});

test("frase clara falada é salva sem chamar a IA", async ({ open, lapso }) => {
  lapso.set({ ...AI, ...AUDIO });
  lapso.transcript = said("Ligar para o dentista amanhã às 10h");
  const bar = await open("capture");

  await emit(bar, "capture:voice");
  await expect(bar.getByText("Ouvindo")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect(bar.getByLabel("Capturar")).toHaveValue("Ligar para o dentista amanhã às 10h");
  await expect(bar.locator(".card")).toContainText("10:00");
  await bar.keyboard.press("Enter");

  await expect.poll(() => lapso.query("SELECT date, time, ai_status FROM items")).toEqual([
    { date: "2026-12-11", time: "10:00", ai_status: "skipped" },
  ]);
  expect(lapso.called("ai_request")).toEqual([]);
});

test("frase duvidosa falada espera a IA e guarda o que ela separou", async ({ open, lapso }) => {
  lapso.set({ ...AI, ...AUDIO });
  lapso.transcript = said("amanhã tenho que levar o carro e buscar a Ana não espera sexta");
  lapso.ai = () =>
    aiAnswer([
      { type: "task", title: "Levar o carro", date: "2026-12-11", time: null, durationMin: null, area: "pessoal", confidence: 0.9 },
      { type: "task", title: "Buscar a Ana", date: "2026-12-18", time: null, durationMin: null, area: "pessoal", confidence: 0.9 },
    ]);
  const bar = await open("capture");

  await emit(bar, "capture:voice");
  await expect(bar.getByText("Ouvindo")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect(bar.getByText("Organizado pela IA")).toBeVisible();
  await expect(bar.locator(".card")).toHaveCount(2);
  await bar.keyboard.press("Enter");

  await expect.poll(() => lapso.query("SELECT title, ai_status FROM items ORDER BY date")).toEqual([
    { title: "Levar o carro", ai_status: "done" },
    { title: "Buscar a Ana", ai_status: "done" },
  ]);
  expect(lapso.called("ai_request")).toHaveLength(1);
});

test("sem ouvir nada, avisa e deixa digitar", async ({ open, lapso }) => {
  lapso.set(AUDIO);
  const bar = await open("capture");
  await emit(bar, "capture:voice");
  await expect(bar.getByText("Ouvindo")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect(bar.getByText("Não ouvi nada")).toBeVisible();
  await bar.keyboard.type("comprar pão");
  await expect(bar.getByLabel("Capturar")).toHaveValue("comprar pão");
});

test("sem transcrição escolhida, aponta para os Ajustes e não grava", async ({ open, lapso }) => {
  const bar = await open("capture");
  await emit(bar, "capture:voice");
  await expect(bar.getByText("escolha a transcrição de voz em Ajustes")).toBeVisible();
  expect(lapso.called("start_recording")).toEqual([]);
});

test("o momento aparece separado do título", async ({ open, lapso }) => {
  const page = await open("capture");
  await page.getByLabel("Capturar").fill("ligar pro banco amanhã depois do almoço");
  await expect(page.getByText("Amanhã · depois do almoço")).toBeVisible();
  await page.keyboard.press("Enter");
  const saved = () => lapso.query("SELECT type, title, date, moment, in_inbox FROM items")[0];
  await expect.poll(saved).toEqual({
    type: "task", title: "Ligar pro banco", date: "2026-12-11", moment: "depois do almoço", in_inbox: 0,
  });
});

test("o aviso pedido na frase aparece antes de salvar", async ({ open, lapso }) => {
  lapso.set(AI);
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("reunião hoje 18h, me avisa 3 min antes");
  await expect(bar.locator(".card")).toContainText("hoje às 18:00 · 1h · aviso às 17:57");
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT type, title, time, lead_min FROM items")).toEqual([
    { type: "event", title: "Reunião", time: "18:00", lead_min: 3 },
  ]);
  expect(lapso.called("ai_request")).toEqual([]);
});

test("'daq 15 min' mostra a hora em que começa", async ({ open, lapso }) => {
  lapso.set(AI);
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("reunião de alinhamento daq a 15 min");
  await expect(bar.locator(".card")).toContainText(/hoje às 14:3\d/);
  await freeze(bar);
  await bar.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toContainText(/Reunião de alinhamento.*hoje às 14:3\d/);
  await bar.clock.runFor(1500);
  await expect(bar.getByRole("status")).toBeVisible();
  await bar.clock.resume();
  await expect.poll(() => lapso.called("hide_capture").length).toBe(1);
  expect(lapso.called("ai_request")).toEqual([]);
});

const LIST = "- comprar pão\n\n- pagar o boleto sexta\n- dentista amanhã 10h";

test("colar uma lista cria um item por linha, e um Ctrl+Z desfaz tudo", async ({ open, lapso }) => {
  const main = await open();
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill(LIST);
  await expect(bar.locator(".card")).toHaveCount(3);
  await expect(bar.getByText("3 linhas, 3 itens")).toBeVisible();
  await bar.keyboard.press("Enter");

  const items = () => lapso.query("SELECT raw, title, date, time, in_inbox, ai_status FROM items ORDER BY rowid");
  await expect.poll(items).toEqual([
    { raw: "comprar pão", title: "Comprar pão", date: null, time: null, in_inbox: 1, ai_status: "skipped" },
    { raw: "pagar o boleto sexta", title: "Pagar o boleto", date: "2026-12-11", time: null, in_inbox: 0, ai_status: "skipped" },
    { raw: "dentista amanhã 10h", title: "Dentista", date: "2026-12-11", time: "10:00", in_inbox: 0, ai_status: "skipped" },
  ]);

  await expect.poll(() => lapso.settings().history).toContain("Capturados 3 itens");
  const status = () => lapso.query("SELECT DISTINCT status FROM items");
  await main.keyboard.press("Control+z");
  await expect.poll(status).toEqual([{ status: "discarded" }]);
  await main.keyboard.press("Control+Shift+z");
  await expect.poll(status).toEqual([{ status: "open" }]);
});

test("com a IA ligada, só a linha duvidosa da lista vai para a fila", async ({ open, lapso }) => {
  lapso.set(AI);
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("comprar pão\nrelatório da Ana, segunda não, terça");
  await expect(bar.locator(".card")).toHaveCount(2);
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT raw, ai_status FROM items ORDER BY rowid")).toEqual([
    { raw: "comprar pão", ai_status: "skipped" },
    { raw: "relatório da Ana, segunda não, terça", ai_status: "pending" },
  ]);
});

test("Shift+Enter quebra a linha, e Ctrl+Enter guarda a lista num item só", async ({ open, lapso }) => {
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("comprar pão");
  await bar.keyboard.press("Shift+Enter");
  await bar.keyboard.type("ligar pro banco");
  await expect(bar.locator(".card")).toHaveCount(2);
  await bar.keyboard.press("Control+Enter");
  await expect.poll(() => lapso.query("SELECT title, in_inbox FROM items")).toEqual([{ title: "comprar pão ligar pro banco", in_inbox: 1 }]);
});

test("↑ com a barra vazia traz de volta o que foi fechado", async ({ open }) => {
  const bar = await open("capture");
  const input = bar.getByLabel("Capturar");
  await input.fill(LIST);
  await bar.keyboard.press("Escape");
  await expect(input).toHaveValue("");
  await bar.keyboard.press("ArrowUp");
  await expect(input).toHaveValue(LIST);
});
