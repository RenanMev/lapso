import type { Page } from "@playwright/test";
import { aiAnswer, emit, expect, settings, test, TODAY } from "./lapso";

const CLAUDE = "https://api.anthropic.com/v1";
const GROQ = "https://api.groq.com/openai/v1";
const URL = "https://api.openai.com/v1";
const KEY = "sk-teste-123456";

const models = (...ids: string[]) => ({ status: 200, body: JSON.stringify({ data: ids.map((id) => ({ id })) }) });
const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const pick = async (page: Page, field: string, option: string) => {
  await page.getByRole("button", { name: field }).click();
  await page.getByRole("option", { name: option }).click();
};
const said = (page: Page, text: string) => expect(page.locator(".save-status")).toHaveText(text);

test("as seções abrem com o mouse e com as setas, e Esc volta para a tela de antes", async ({ open, lapso }) => {
  lapso.add({ title: "Uma ideia", type: "note" });
  const page = await open();
  await page.getByRole("button", { name: "Notas" }).click();
  await page.keyboard.press("Control+,");
  await expect(tab(page, "Geral")).toBeFocused();
  for (const name of ["Inteligência artificial", "Voz", "Avisos", "Seus dados", "Geral"]) {
    await page.keyboard.press("ArrowDown");
    await expect(tab(page, name)).toBeFocused();
    await expect(page.getByRole("tabpanel")).toHaveAccessibleName(name);
  }
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Seus dados");
  await tab(page, "Voz").click();
  await expect(page.getByRole("tabpanel")).toContainText("O Lapso não usa o microfone.");

  // Uma lista aberta: o primeiro Esc só fecha a lista.
  await page.getByRole("button", { name: "Serviço" }).click();
  await expect(page.getByPlaceholder("Buscar")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder("Buscar")).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();

  // Um atalho sendo gravado: só cancela a gravação.
  await tab(page, "Geral").click();
  const recorder = page.getByRole("button", { name: "Atalho de captura" });
  await recorder.click();
  await expect(recorder).toContainText("Aperte o novo atalho");
  await page.keyboard.press("Escape");
  await expect(recorder).toHaveText("Ctrl+Alt+N");

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notas");

  await page.keyboard.press("Control+,");
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("o Tab passa por tudo da seção e não sai dos Ajustes", async ({ open, lapso }) => {
  lapso.set({ ai_auto: "1", ai_auto_on: "openai", ai_uses: JSON.stringify([{ text: "comprar pão", model: "", failed: [] }]) });
  lapso.keys.set(URL, KEY);
  const page = await settings(open, "Inteligência artificial");
  await expect(page.getByText("O que cada frase usou")).toBeVisible();
  const seen: string[] = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    seen.push(await page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent!.trim()));
  }
  expect(seen).toEqual(["", "auto-openai", "auto-add", "ai-chat", "O que cada frase usou", "Voltar Esc", "tab-ai", ""]);
});

test("escolher um serviço guarda a chave no cofre e só mostra o começo dela", async ({ open, lapso }) => {
  lapso.ai = (req) => (req.url.endsWith("/models") ? models("gpt-6-luna") : aiAnswer([]));
  const page = await settings(open, "Inteligência artificial");
  await expect(page.getByText("nada sai do computador")).toBeVisible();
  await page.getByRole("radio", { name: "Usar só uma" }).check();
  await pick(page, "Serviço", "GPT (OpenAI)");

  // Sem a chave, o serviço fica escolhido, mas não pode ser usado.
  await expect(page.getByText("Falta a chave. Até lá, o Lapso entende as frases sozinho.")).toBeVisible();
  await expect(tab(page, "Inteligência artificial")).toContainText("Sem chave");
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_provider: "openai", ai_url: "" });

  await page.getByRole("textbox", { name: "Chave" }).fill(KEY);
  await page.getByRole("button", { name: "Testar" }).click();
  await expect(page.getByText("Funcionou")).toBeVisible();
  await expect(page.getByText("O que você escreve vai para GPT (OpenAI), inclusive enquanto digita.")).toBeVisible();
  await expect(tab(page, "Inteligência artificial")).toContainText("Ligada");
  expect(lapso.keys.get(URL)).toBe(KEY);
  expect(JSON.stringify(lapso.query("SELECT * FROM settings"))).not.toContain(KEY);
  expect(lapso.settings()).toMatchObject({ ai_provider: "openai", ai_model: "gpt-6-luna", ai_url: URL });

  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+,");
  await tab(page, "Inteligência artificial").click();
  await expect(page.getByPlaceholder("sk-tes****")).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
});

test("chave vazia ou recusada avisa no campo, e nada é enviado sem ela", async ({ open, lapso }) => {
  lapso.ai = () => ({ status: 401, body: "{}" });
  const page = await settings(open, "Inteligência artificial");
  await page.getByRole("radio", { name: "Usar só uma" }).check();
  await pick(page, "Serviço", "GPT (OpenAI)");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("alert")).toHaveText("Cole a sua chave.");

  await page.getByRole("textbox", { name: "Chave" }).fill("errada");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("A chave não foi aceita.");
  await expect(page.getByRole("textbox", { name: "Chave" })).toHaveAttribute("aria-invalid", "true");
  expect(lapso.keys.size).toBe(0);

  lapso.calls.length = 0;
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("amanhã tenho que levar o carro, não espera");
  await expect(bar.locator(".card")).toHaveCount(1);
  await bar.waitForTimeout(1500);
  expect(lapso.called("ai_request")).toEqual([]);
});

test("desligar e ligar de novo não esquece o serviço, e quem já usava encontra tudo igual", async ({ open, lapso }) => {
  lapso.keys.set(CLAUDE, KEY);
  lapso.ai = () => models("claude-haiku-5-5", "claude-sonnet-5-5");
  lapso.set({ ai_provider: "anthropic", ai_model: "claude-sonnet-5-5", ai_url: CLAUDE, ai_chat: "1", ai_tools_off: "links" });
  const page = await settings(open, "Inteligência artificial");
  await expect(page.getByLabel("Usar só uma")).toBeChecked();
  await expect(page.getByRole("button", { name: "Serviço" })).toContainText("Claude (Anthropic)");
  await expect(page.getByRole("button", { name: "Modelo" })).toContainText("claude-sonnet-5-5");
  await expect(page.getByLabel("Conversar e mudar meus itens")).toBeChecked();
  await expect(page.getByLabel("Abrir links, depois que eu confirmar")).not.toBeChecked();
  await expect(page.getByLabel("Ler o texto copiado, quando eu pedir")).toBeChecked();

  await page.getByRole("radio", { name: "Desligada" }).check();
  await expect(page.getByText("nada sai do computador")).toBeVisible();
  await expect(tab(page, "Inteligência artificial")).toContainText("Desligada");
  await expect(page.getByRole("button", { name: "Serviço" })).toHaveCount(0);
  await said(page, "Salvo");
  lapso.calls.length = 0;
  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("amanhã tenho que levar o carro, não espera");
  await bar.waitForTimeout(1500);
  expect(lapso.called("ai_request")).toEqual([]);

  await page.getByRole("radio", { name: "Usar só uma" }).check();
  await expect(page.getByRole("button", { name: "Serviço" })).toContainText("Claude (Anthropic)");
  await expect(page.getByRole("button", { name: "Modelo" })).toContainText("claude-sonnet-5-5");
  await page.getByRole("button", { name: "Usar claude-haiku-5-5" }).click();
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_model: "claude-haiku-5-5", ai_url: CLAUDE, ai_off: "0" });
});

test("endereço inválido avisa no campo e deixa de ser usado", async ({ open, lapso }) => {
  lapso.ai = () => models("modelo-local");
  const page = await settings(open, "Inteligência artificial");
  await page.getByRole("radio", { name: "Usar só uma" }).check();
  await pick(page, "Serviço", "Ollama");
  await expect(page.getByText("O que você escreve vai só para a IA neste endereço.")).toBeVisible();
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_model: "modelo-local", ai_url: "http://localhost:11434/v1" });

  await page.getByLabel("Endereço").fill("localhost");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("alert")).toHaveText("Informe uma URL válida com http:// ou https://.");
  await expect(tab(page, "Inteligência artificial")).toContainText("Sem endereço");
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_provider: "ollama", ai_url: "" });

  // Sair com Esc também vale como sair do campo.
  await page.getByLabel("Endereço").fill("http://localhost:1234/v1/");
  await page.keyboard.press("Escape");
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_url: "http://localhost:1234/v1" });
});

test("escolher por mim usa a IA mais barata e, se ela falhar, a próxima", async ({ open, lapso }) => {
  lapso.keys.set(URL, KEY);
  lapso.keys.set(CLAUDE, "sk-ant-teste");
  lapso.set({ ai_provider: "anthropic", ai_model: "claude-haiku-5-5", ai_url: CLAUDE });
  const answer = { type: "task", title: "Levar o carro", date: "2026-12-11", time: null, durationMin: null, area: null, confidence: 0.9 };
  lapso.ai = (req) =>
    req.url.startsWith(URL)
      ? { status: 429, body: "{}" }
      : { status: 200, body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ items: [answer] }) }] }) };
  const asked = () => lapso.called("ai_request").filter((c) => !c.args.req.url.includes("/models")).map((c) => new globalThis.URL(c.args.req.url).origin);
  const page = await settings(open, "Inteligência artificial");
  await page.getByRole("radio", { name: "Escolher por mim" }).check();
  await expect(page.getByLabel("Claude (Anthropic)")).toBeChecked();
  await expect(page.getByText("O que você escreve vai para Claude (Anthropic), a mais barata, inclusive enquanto digita.", { exact: true })).toBeVisible();
  await page.getByLabel("GPT (OpenAI)").check();
  await expect(page.getByText("vai para GPT (OpenAI), a mais barata, inclusive enquanto digita. Se falhar, vai para Claude (Anthropic).")).toBeVisible();
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_auto: "1", ai_auto_on: "anthropic,openai" });
  await page.keyboard.press("Escape");

  const bar = await open("capture");
  await bar.getByLabel("Capturar").fill("amanhã tenho que levar o carro, não espera");
  await expect(bar.getByText("Organizado pela IA")).toBeVisible();
  await bar.keyboard.press("Enter");
  await expect.poll(() => lapso.query("SELECT title FROM items")).toEqual([{ title: "Levar o carro" }]);
  expect(asked()).toEqual(["https://api.openai.com", "https://api.anthropic.com"]);

  await page.keyboard.press("Control+,");
  await tab(page, "Inteligência artificial").click();
  await page.getByText("O que cada frase usou").click();
  await expect(page.locator(".ai-uses li")).toContainText(["GPT (OpenAI) não respondeuclaude-haiku-5-5"]);
  await page.getByLabel("Claude (Anthropic)").uncheck();
  await expect.poll(() => lapso.settings()).toMatchObject({ ai_auto_on: "openai" });
  lapso.calls.length = 0;
  await emit(bar, "capture:open");
  await bar.getByLabel("Capturar").fill("amanhã tenho que buscar a Ana, não espera");
  await expect(bar.locator(".card")).toHaveCount(1);
  await bar.waitForTimeout(1500);
  expect(asked()).toEqual(["https://api.openai.com"]);

  await page.getByLabel("GPT (OpenAI)").uncheck();
  await expect(page.getByText("Nenhuma IA ligada")).toBeVisible();
  await expect(tab(page, "Inteligência artificial")).toContainText("Desligada");
});

test("escolher por mim sem nenhuma chave pede uma, e ela já fica ligada", async ({ open, lapso }) => {
  lapso.ai = () => models("openai/gpt-oss-20b");
  const page = await settings(open, "Inteligência artificial");
  await page.getByRole("radio", { name: "Escolher por mim" }).check();
  await expect(tab(page, "Inteligência artificial")).toContainText("Sem chave");
  await pick(page, "Adicionar chave", "Groq");
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Cole a sua chave.");
  await page.getByLabel("Chave", { exact: true }).fill(KEY);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("switch", { name: "Groq" })).toBeChecked();
  await expect(tab(page, "Inteligência artificial")).toContainText("Ligada");
  expect(lapso.keys.get(GROQ)).toBe(KEY);
  expect(lapso.settings()).toMatchObject({ ai_auto: "1", ai_auto_on: "groq" });
});

test("a chave vale para texto e voz: removida em uma, a outra deixa de usar", async ({ open, lapso }) => {
  lapso.keys.set(URL, KEY);
  lapso.ai = () => models("gpt-6-luna", "gpt-transcribe");
  lapso.set({ ai_provider: "openai", ai_model: "gpt-6-luna", ai_url: URL, audio_provider: "openai", audio_model: "gpt-transcribe", audio_url: URL });
  const page = await settings(open, "Voz");
  await expect(page.getByText("Ao terminar de falar, o áudio vai para GPT (OpenAI).")).toBeVisible();
  await page.getByRole("button", { name: "Remover" }).click();
  await said(page, "Chave removida");
  await expect(page.getByText("Falta a chave. Até lá, o Lapso não usa o microfone.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Chave" })).toBeFocused();
  await expect(tab(page, "Voz")).toContainText("Sem chave");
  await tab(page, "Inteligência artificial").click();
  await expect(page.getByText("Falta a chave. Até lá, o Lapso entende as frases sozinho.")).toBeVisible();
  expect(lapso.settings()).toMatchObject({ ai_url: "", audio_url: "" });
  expect(lapso.called("set_voice_shortcut").at(-1)!.args).toEqual({ accelerator: null });

  await page.getByRole("textbox", { name: "Chave" }).fill(KEY);
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(tab(page, "Voz")).toContainText("Ligada");
  expect(lapso.settings()).toMatchObject({ ai_url: URL, audio_url: URL });
  expect(lapso.called("set_voice_shortcut").at(-1)!.args).toEqual({ accelerator: "Ctrl+Alt+M" });
});

test("a Voz liga com o serviço e guarda o microfone e o atalho", async ({ open, lapso }) => {
  lapso.keys.set(GROQ, KEY);
  lapso.microphones = [{ id: "usb", name: "Fone USB" }];
  lapso.ai = () => models("whisper-large-v3-turbo");
  const page = await settings(open, "Voz");
  await expect(page.getByText("Atalho para falar")).toHaveCount(0);
  await pick(page, "Serviço", "Groq");
  await expect(tab(page, "Voz")).toContainText("Ligada");
  await pick(page, "Entrada de som", "Fone USB");
  const recorder = page.getByRole("button", { name: "Atalho para falar" });
  await recorder.click();
  await page.keyboard.press("Control+Alt+N");
  await expect(page.getByRole("alert")).toHaveText("Ctrl+Alt+N já tem outro uso.");
  await recorder.click();
  await page.keyboard.press("Control+Alt+J");
  await expect(recorder).toHaveText("Ctrl+Alt+J");
  await expect.poll(() => lapso.settings()).toMatchObject({ audio_provider: "groq", audio_url: GROQ, audio_mic: "usb", audio_shortcut: "Ctrl+Alt+J" });

  await pick(page, "Serviço", "Desligada");
  await expect(tab(page, "Voz")).toContainText("Desligada");
  await expect.poll(() => lapso.called("set_voice_shortcut").at(-1)!.args).toEqual({ accelerator: null });
});

test("um atalho recusado não troca o anterior", async ({ open, lapso }) => {
  const page = await settings(open, "Geral");
  const recorder = page.getByRole("button", { name: "Atalho de captura" });
  lapso.shortcutError = "em uso por outro app";
  await recorder.click();
  await page.keyboard.press("Control+Alt+K");
  await expect(page.getByRole("alert")).toHaveText("Não deu pra usar Ctrl+Alt+K: em uso por outro app");
  await expect(recorder).toHaveText("Ctrl+Alt+N");

  lapso.shortcutError = null;
  await recorder.click();
  await page.keyboard.press("Control+Alt+K");
  await expect(recorder).toHaveText("Ctrl+Alt+K");
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.getByLabel("Abrir junto com o sistema").check();
  await said(page, "Salvo");
  expect(lapso.called("plugin:autostart|enable")).toHaveLength(1);
});

test("abrir um item pelo aviso ou pela bandeja fecha os Ajustes", async ({ open, lapso }) => {
  lapso.add({ id: "boleto", title: "Pagar o boleto", date: TODAY, time: "18:00" });
  const page = await settings(open, "Avisos");
  await emit(page, "notice", { action: "open", item: "boleto" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("option", { selected: true })).toContainText("Pagar o boleto");
});

test("tudo cabe na janela mínima, sem rolagem lateral", async ({ open, lapso }) => {
  lapso.keys.set(URL, KEY);
  lapso.ai = () => models("gpt-6-luna");
  lapso.set({ ai_provider: "openai", ai_model: "gpt-6.2-sol", ai_url: URL, ai_chat: "1", audio_provider: "custom", audio_url: "", audio_model: "" });
  const page = await settings(open, "Geral");
  await page.setViewportSize({ width: 720, height: 480 });
  for (const name of ["Geral", "Inteligência artificial", "Voz", "Avisos", "Seus dados"]) {
    await tab(page, name).click();
    await page.waitForTimeout(150);
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll(".settings, .settings .side, .settings-main, .settings [role=tab], .row, .row .ctl, .seg")]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    );
    expect(wide, name).toEqual([]);
  }
  await tab(page, "Inteligência artificial").click();
  await pick(page, "Serviço", "Outra compatível com a OpenAI");
  await expect(tab(page, "Inteligência artificial")).toContainText("Sem endereço");
  const label = (await tab(page, "Inteligência artificial").boundingBox())!;
  const state = (await tab(page, "Inteligência artificial").locator("small").boundingBox())!;
  expect(state.x + state.width).toBeLessThanOrEqual(label.x + label.width);
});
