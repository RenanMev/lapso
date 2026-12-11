import { expect, test, TODAY } from "./lapso";

test("o painel da bandeja mostra o dia e leva à captura e ao app", async ({ open, lapso }) => {
  lapso.add({ title: "Café com a equipe", type: "event", date: TODAY, time: "15:00" });
  for (const n of [1, 2, 3, 4]) lapso.add({ title: `Tarefa ${n}`, date: TODAY });
  lapso.add({ title: "Só amanhã", date: "2026-12-11" });
  lapso.add({ title: "Sem dia", in_inbox: 1 });
  const page = await open("tray");

  const rows = page.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("15:00Café com a equipe");
  await expect(page.getByText("e mais 1")).toBeVisible();
  await expect(page.getByText("1 no Inbox esperando você")).toBeVisible();

  await page.getByRole("button", { name: "Capturar" }).click();
  await page.getByRole("button", { name: "Abrir o Lapso" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => lapso.called("show_capture").length).toBe(1);
  await expect.poll(() => lapso.called("show_main").length).toBe(1);
  await expect.poll(() => lapso.called("plugin:window|hide").length).toBe(1);
});

test("o painel da bandeja sem nada pra hoje", async ({ open }) => {
  const page = await open("tray");
  await expect(page.getByText("Nada mais pra hoje.")).toBeVisible();
  await expect(page.getByText("Inbox zerado")).toBeVisible();
});
