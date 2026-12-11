import { expect, test, TODAY } from "./lapso";

test("o painel da bandeja mostra o dia e leva à captura e ao app", async ({ open, lapso }) => {
  lapso.add({ title: "Café com a equipe", type: "event", date: TODAY, time: "15:00" });
  for (const n of [1, 2, 3, 4]) lapso.add({ title: `Tarefa ${n}`, date: TODAY });
  lapso.add({ title: "Só amanhã", date: "2026-12-11" });
  lapso.add({ title: "Sem dia", in_inbox: 1 });
  const page = await open("tray");

  const rows = page.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveText("15:00Café com a equipeem 39 min");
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

test("o tempo até o próximo item anda com o painel aberto", async ({ open, lapso }) => {
  lapso.add({ title: "Café com a equipe", type: "event", date: TODAY, time: "15:00" });
  lapso.add({ title: "Aula de violão", type: "event", date: TODAY, time: "19:00" });
  lapso.add({ title: "Regar as plantas", date: TODAY });
  const page = await open("tray");
  const rows = page.getByRole("listitem");
  await expect(rows).toHaveText(["15:00Café com a equipeem 39 min", "19:00Aula de violão", "Regar as plantas"]);
  await page.clock.fastForward("10:00");
  await expect(rows.first()).toContainText("em 29 min");
  await page.clock.fastForward("30:00");
  await expect(rows.first()).toContainText("até 16:00");
  await page.clock.fastForward("01:00:00");
  await expect(rows.first()).toContainText("19:00Aula de violãoem 2h59");
  await page.clock.fastForward("05:00:00");
  await expect(rows).toHaveText(["Regar as plantas"]);
});
