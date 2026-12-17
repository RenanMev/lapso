import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, test as base, type Page } from "@playwright/test";

type Answer = { status: number; body: string };
type Row = Record<string, SQLInputValue>;

const NOW = new Date("2026-12-10T14:21:00-03:00");
export const TODAY = "2026-12-10";

const rust = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
const SCHEMA = [...rust.matchAll(/sql: r#"(.*?)"#/gs)].map((m) => m[1]).join("\n");

class Lapso {
  readonly calls: Array<{ cmd: string; args: any }> = [];
  readonly keys = new Map<string, string>();
  ai: (req: any) => Answer = () => {
    throw "sem rede";
  };
  transcript: Answer = { status: 200, body: JSON.stringify({ text: "" }) };
  clipboard = "";
  microphones: Array<{ id: string; name: string }> = [];
  /** Por que o sistema recusa um atalho de captura novo. */
  shortcutError: string | null = null;
  /** As respostas do Rust ao exportar e importar. Um texto é um erro. */
  backup: { saved: number | null; read: object | string | null; imported: object | string } = { saved: null, read: null, imported: {} };
  private readonly db = new DatabaseSync(":memory:");

  constructor() {
    this.db.exec(SCHEMA);
  }

  query(sql: string, values: SQLInputValue[] = []): Row[] {
    const statement = this.db.prepare(sql);
    const named = Object.fromEntries(values.map((v, i) => [`$${i + 1}`, v]));
    return statement.all(named).map((row) => ({ ...row }));
  }

  private execute(sql: string, values: SQLInputValue[]) {
    const named = Object.fromEntries(values.map((v, i) => [`$${i + 1}`, v]));
    const { changes, lastInsertRowid } = this.db.prepare(sql).run(named);
    return [Number(changes), Number(lastInsertRowid)];
  }

  add(item: Row) {
    const row: Row = {
      id: crypto.randomUUID(),
      capture_id: crypto.randomUUID(),
      raw: item.title!,
      type: "task",
      confidence: 0.9,
      ai_status: "skipped",
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      ...item,
    };
    const columns = Object.keys(row);
    this.execute(
      `INSERT INTO items (${columns}) VALUES (${columns.map((_, i) => `$${i + 1}`)})`,
      Object.values(row),
    );
  }

  set(settings: Record<string, string>) {
    for (const [key, value] of Object.entries(settings)) {
      this.execute("INSERT INTO settings VALUES ($1, $2)", [key, value]);
    }
  }

  settings = () => Object.fromEntries(this.query("SELECT * FROM settings").map((r) => [r.key, r.value]));

  called = (cmd: string) => this.calls.filter((c) => c.cmd === cmd);

  invoke(cmd: string, args: any): unknown {
    this.calls.push({ cmd, args });
    switch (cmd) {
      case "plugin:sql|load":
        return args.db;
      case "plugin:sql|select":
        return this.query(args.query, args.values);
      case "plugin:sql|execute":
        return this.execute(args.query, args.values);
      case "plugin:autostart|is_enabled":
        return false;
      case "get_shortcut_status":
        return { accelerator: "Ctrl+Alt+N", registered: true, error: null, wayland: false };
      case "set_shortcut":
        if (this.shortcutError) throw this.shortcutError;
        return { accelerator: args.accelerator, registered: true, error: null, wayland: false };
      case "list_microphones":
        return this.microphones;
      case "ai_request":
        return this.ai(args.req);
      case "transcribe_recording":
        return this.transcript;
      case "plugin:clipboard-manager|read_text":
        return this.clipboard;
      case "plugin:clipboard-manager|write_text":
        this.clipboard = args.text;
        return null;
      case "plugin:opener|open_url":
        return null;
      case "export_items":
        return this.backup.saved;
      case "read_backup":
        if (typeof this.backup.read === "string") throw this.backup.read;
        return this.backup.read;
      case "import_backup":
        if (typeof this.backup.imported === "string") throw this.backup.imported;
        return this.backup.imported;
      case "ai_key_hint":
        return this.keys.has(args.url) ? `${this.keys.get(args.url)!.slice(0, 6)}****` : null;
      case "set_ai_key":
        if (args.key) this.keys.set(args.url, args.key);
        else this.keys.delete(args.url);
        return null;
      case "show_capture":
      case "show_main":
      case "hide_capture":
      case "set_voice_shortcut":
      case "set_focus_alarm":
      case "set_focusing":
      case "cancel_ai_request":
      case "start_recording":
      case "stop_recording":
      case "discard_recording":
        return null;
      case "nota_shown":
        return false;
      case "nota_ready":
        return { side: "end", tab: false, drag: false, pinned: true, stow: false, pull: [null, null] };
    }
    if (/^nota_/.test(cmd)) return null;
    if (/^plugin:(window|autostart)\|/.test(cmd)) return null;
    throw `comando sem simulação: ${cmd}`;
  }
}

function fakeTauri(label: string) {
  const callbacks = new Map<number, (value: unknown) => void>();
  const listeners = new Map<number, string>();
  const channel = new BroadcastChannel("tauri");
  let last = 0;

  const deliver = ({ event, payload }: { event: string; payload?: unknown }) => {
    for (const [id, name] of listeners) if (name === event) callbacks.get(id)?.({ event, id, payload });
  };
  channel.onmessage = (e) => deliver(e.data);

  const w = window as any;
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  w.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } },
    transformCallback(callback: (value: unknown) => void) {
      callbacks.set(++last, callback);
      return last;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    async invoke(cmd: string, args: any = {}) {
      if (cmd === "plugin:event|listen") {
        listeners.set(args.handler, args.event);
        return args.handler;
      }
      if (cmd === "plugin:event|unlisten") return void listeners.delete(args.eventId);
      if (cmd === "plugin:event|emit") {
        const message = { event: args.event, payload: args.payload };
        deliver(message);
        return channel.postMessage(message);
      }
      if (cmd === "start_recording") callbacks.get(args.onLevel.id)?.({ index: 0, message: 0.3 });
      const { error, value } = await w.rust(cmd, JSON.stringify(args));
      if (error !== undefined) throw error;
      return value;
    },
  };
}

export const emit = (page: Page, event: string, payload?: unknown) =>
  page.evaluate((args) => (window as any).__TAURI_INTERNALS__.invoke("plugin:event|emit", args), { event, payload });

/** Abre a janela principal nos Ajustes, na seção pedida. */
export async function settings(open: () => Promise<Page>, section: string): Promise<Page> {
  const page = await open();
  await page.keyboard.press("Control+,");
  await page.getByRole("tab", { name: section }).click();
  return page;
}

export const freeze = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);

export const aiAnswer = (items: object[]): Answer => ({
  status: 200,
  body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items }) } }] }),
});

export const test = base.extend<{ lapso: Lapso; open: (label?: "main" | "capture" | "tray" | "nota") => Promise<Page> }>({
  lapso: async ({}, use) => use(new Lapso()),
  open: async ({ context, lapso }, use) => {
    const errors: unknown[] = [];
    await context.clock.install({ time: NOW });
    await context.exposeFunction("rust", (cmd: string, args: string) => {
      try {
        return { value: lapso.invoke(cmd, JSON.parse(args)) };
      } catch (error) {
        if (error instanceof Error || String(error).startsWith("comando sem simulação")) errors.push(error);
        return { error: String(error) };
      }
    });
    await use(async (label = "main") => {
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error));
      await page.addInitScript(fakeTauri, label);
      await page.goto("/");
      await expect(label === "capture" ? page.getByLabel("Capturar") : page.getByRole("heading", { level: 1 })).toBeVisible();
      return page;
    });
    expect(errors).toEqual([]);
  },
});

export { expect };
