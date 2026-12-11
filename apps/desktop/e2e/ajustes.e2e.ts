import { aiAnswer, emit, expect, test } from "./lapso";

const CLAUDE = "https://api.anthropic.com/v1";

const KEY = "sk-teste-123456";
const URL = "https://api.openai.com/v1";

test("escolher a IA guarda a chave no cofre e só mostra o começo dela", async ({ open, lapso }) => {
  lapso.ai = (req) =>
    req.url.endsWith("/models") ? { status: 200, body: JSON.stringify({ data: [{ id: "gpt-6-luna" }] }) } : aiAnswer([]);
  const page = await open();

  await page.keyboard.press("Control+,");
  const dialog = page.getByRole("dialog", { name: "Ajustes" });
  await dialog.getByRole("button", { name: "Inteligência artificial" }).click();
  await page.getByRole("option", { name: "GPT (OpenAI)" }).click();
  await dialog.getByLabel("Chave").fill(KEY);
  await dialog.getByRole("button", { name: "Testar" }).click();
  await expect(dialog.getByText("Funcionou")).toBeVisible();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();

  expect(lapso.keys.get(URL)).toBe(KEY);
  expect(JSON.stringify(lapso.query("SELECT * FROM settings"))).not.toContain(KEY);
  expect(lapso.settings()).toMatchObject({ ai_provider: "openai", ai_model: "gpt-6-luna", ai_url: URL });

  await page.keyboard.press("Control+,");
  await expect(dialog.getByPlaceholder("sk-tes****")).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
});

test("chave recusada avisa, e sem chave não salva", async ({ open, lapso }) => {
  lapso.ai = () => ({ status: 401, body: "{}" });
  const page = await open();

  await page.keyboard.press("Control+,");
  const dialog = page.getByRole("dialog", { name: "Ajustes" });
  await dialog.getByRole("button", { name: "Inteligência artificial" }).click();
  await page.getByRole("option", { name: "GPT (OpenAI)" }).click();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Cole a sua chave.");

  await dialog.getByLabel("Chave").fill("errada");
  await dialog.getByRole("button", { name: "Testar" }).click();
  await expect(dialog.getByText("A chave não foi aceita.").first()).toBeVisible();
  expect(lapso.settings()).not.toHaveProperty("ai_provider");
});

test("escolher o modelo por mim usa a IA mais barata e, se ela falhar, a próxima", async ({ open, lapso }) => {
  lapso.keys.set(URL, KEY);
  lapso.keys.set(CLAUDE, "sk-ant-teste");
  lapso.set({ ai_provider: "anthropic", ai_model: "claude-haiku-5-5", ai_url: CLAUDE });
  const answer = { type: "task", title: "Levar o carro", date: "2026-12-11", time: null, durationMin: null, area: null, confidence: 0.9 };
  lapso.ai = (req) =>
    req.url.startsWith(URL)
      ? { status: 429, body: "{}" }
      : { status: 200, body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ items: [answer] }) }] }) };
  const asked = () => lapso.called("ai_request").filter((c) => !c.args.req.url.includes("/models")).map((c) => new globalThis.URL(c.args.req.url).origin);
  const page = await open();

  await page.keyboard.press("Control+,");
  const dialog = page.getByRole("dialog", { name: "Ajustes" });
  await dialog.getByLabel("Escolher o modelo por mim").check();
  await expect(dialog.getByLabel("Claude (Anthropic)")).toBeChecked();
  await dialog.getByLabel("GPT (OpenAI)").check();
  await expect(dialog.getByText("vai para o gpt-6-luna, o mais barato")).toBeVisible();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  expect(lapso.settings()).toMatchObject({ ai_auto: "1", ai_auto_on: "anthropic,openai" });

  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("amanhã tenho que levar o carro, não espera");
  await expect(bar.getByText("Organizado pela IA")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT title FROM items")).toEqual([{ title: "Levar o carro" }]);
  expect(asked()).toEqual([
    "https://api.openai.com",
    "https://api.anthropic.com",
  ]);

  await page.keyboard.press("Control+,");
  await dialog.getByText("O que cada frase usou").click();
  await expect(dialog.locator(".ai-uses li")).toContainText(["GPT (OpenAI) não respondeuclaude-haiku-5-5"]);
  await dialog.getByLabel("Claude (Anthropic)").uncheck();
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
  lapso.calls.length = 0;
  await emit(bar, "capture:open");
  await bar.getByLabel("Capturar").fill("amanhã tenho que buscar a Ana, não espera");
  await expect(bar.locator(".card")).toHaveCount(1);
  await bar.waitForTimeout(1500);
  expect(asked()).toEqual(["https://api.openai.com"]);
});
