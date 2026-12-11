import { TODAY, emit, expect, test } from "./lapso";

const AI = { ai_provider: "openai", ai_model: "gpt-6-luna", ai_url: "https://api.openai.com/v1" };
const call = (name: string, args: object) => ({
  status: 200,
  body: JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: name, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] }),
});
const say = (content: string) => ({ status: 200, body: JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }) });

test("pedir na barra mostra o que muda, aplica no app e um Ctrl+Z desfaz tudo", async ({ open, lapso }) => {
  lapso.set({ ...AI, ai_chat: "1" });
  lapso.add({ id: "rel", title: "Mandar o relatório", date: TODAY, time: "16:00" });
  lapso.add({ id: "pao", title: "Comprar pão", date: TODAY });
  const answers = [
    () => call("buscar_itens", {}),
    () => call("mudar_item", { id: "i1", data: "2026-12-11" }),
    () => call("criar_item", { tipo: "tarefa", titulo: "Abrir o relatório do mês passado", data: "2026-12-11" }),
    () => say("Passei o relatório pra amanhã e criei um primeiro passo."),
  ];
  lapso.ai = () => answers.shift()!();
  const main = await open();
  const bar = await open("capture");

  await bar.getByLabel("Capturar").fill("joga o relatório pra amanhã");
  await expect(bar.getByText("Pedido para a IA")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect(bar.getByText("Passei o relatório pra amanhã")).toBeVisible();
  await expect(bar.getByLabel('"Mandar o relatório": amanhã')).toBeChecked();
  await expect(bar.getByLabel('Criar "Abrir o relatório do mês passado" amanhã')).toBeChecked();
  expect(lapso.query("SELECT date FROM items WHERE id = 'rel'")).toEqual([{ date: TODAY }]);
  const sent = JSON.parse(lapso.called("ai_request")[1]!.args.req.body);
  expect(sent.messages.at(-1).content).toContain("Mandar o relatório");

  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT title, date FROM items WHERE status = 'open' ORDER BY title")).toEqual([
    { title: "Abrir o relatório do mês passado", date: "2026-12-11" },
    { title: "Comprar pão", date: TODAY },
    { title: "Mandar o relatório", date: "2026-12-11" },
  ]);
  await expect(main.getByText("Feito pela IA: 2 mudanças")).toBeVisible();

  await main.keyboard.press("Control+z");
  await expect.poll(() => lapso.query("SELECT title, date FROM items WHERE status = 'open' ORDER BY title")).toEqual([
    { title: "Comprar pão", date: TODAY },
    { title: "Mandar o relatório", date: TODAY },
  ]);
});

test("desmarcar deixa de fora, e sem a opção ligada a barra só anota", async ({ open, lapso }) => {
  lapso.set({ ...AI, ai_chat: "1" });
  lapso.add({ id: "pao", title: "Comprar pão", date: TODAY });
  const answers = [() => call("concluir_item", { id: "i9" }), () => call("buscar_itens", { texto: "pão" }), () => call("concluir_item", { id: "i1" }), () => say("Marquei o pão.")];
  lapso.ai = () => answers.shift()!();
  await open();
  const bar = await open("capture");

  await bar.getByLabel("Capturar").fill("conclui o pão");
  await bar.keyboard.press("Enter");
  await bar.getByLabel('Concluir "Comprar pão"').uncheck();
  await bar.getByLabel("Capturar").focus();
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.called("hide_capture").length).toBe(1);
  expect(lapso.query("SELECT status FROM items")).toEqual([{ status: "open" }]);

  lapso.query("UPDATE settings SET value = '0' WHERE key = 'ai_chat'");
  lapso.calls.length = 0;
  await emit(bar, "capture:open");
  await bar.getByLabel("Capturar").fill("conclui o relatório amanhã");
  await expect(bar.locator(".card")).toHaveCount(1);
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT title FROM items WHERE id <> 'pao'")).toHaveLength(1);
});
