import { aiAnswer, expect, test } from "./lapso";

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
