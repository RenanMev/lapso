import { aiAnswer, expect, test } from "./lapso";

const AI = { ai_provider: "openai", ai_model: "gpt-6-luna", ai_url: "https://api.openai.com/v1" };
const LINK = "https://exemplo.com/p/4377f4d38da3?v=8170b7b2";

test("o link que a IA esqueceu aparece na prévia, fica na nota e vai junto ao copiar", async ({ open, lapso }) => {
  lapso.set(AI);
  lapso.ai = () => aiAnswer([{ type: "note", title: "Link do projeto", date: null, time: null, durationMin: null, area: null, confidence: 0.9 }]);
  const main = await open();
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill(`link projeto:${LINK}`);
  await expect(bar.getByText("Organizado pela IA")).toBeVisible();
  await expect(bar.locator(".card")).toContainText(LINK);
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT type, title, body FROM items")).toEqual([{ type: "note", title: "Link do projeto", body: LINK }]);

  await main.getByRole("button", { name: "Notas" }).click();
  await expect(main.getByRole("option")).toContainText(LINK);
  await main.keyboard.press("Control+c");
  await expect.poll(() => lapso.clipboard).toBe(`Link do projeto\n${LINK}`);
  await main.keyboard.press("Enter");
  await expect(main.getByRole("textbox", { name: "Texto da nota" })).toHaveValue(LINK);
});

test("com a IA desligada, o link fica inteiro, mesmo com data e hora dentro dele", async ({ open, lapso }) => {
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("revisar https://exemplo.com/05/11/ata?t=15:30;b=2 amanhã");
  await bar.keyboard.press("Enter");
  await expect
    .poll(() => lapso.query("SELECT title, date, time FROM items"))
    .toEqual([{ title: "Revisar https://exemplo.com/05/11/ata?t=15:30;b=2", date: "2026-12-11", time: null }]);
});
