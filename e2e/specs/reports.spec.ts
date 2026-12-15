import { expect, runState, test } from "../support/project-features";
import { moduleInstalled, needsModules } from "../support/modules";

test("lists every area's records with CSV export (Community lists)", async ({ page }) => {
  const { project } = await runState();
  await page.goto(`/projects/${project.id}/reports?view=lists&module=issues`);

  await expect(page.getByRole("heading", { name: "Raporlar", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Liste" })).toHaveValue("issues");
  await expect(page.getByRole("heading", { name: "Sorunlar", exact: true })).toBeVisible();
  const csv = page.getByRole("link", { name: "CSV İndir" });
  await expect(csv).toHaveAttribute("href", `/api/v1/projects/${project.id}/reports/datasets/issues/csv`);
  const res = await page.request.get(`/api/v1/projects/${project.id}/reports/datasets/issues/csv`);
  expect(res.status()).toBe(200);
  expect((await res.text()).split("\r\n")[0]).toContain("Başlık");
  if (!moduleInstalled("platform")) {
    // Without the report builder: no dashboards tab, no builder buttons, and the hint to Enterprise.
    await expect(page.getByRole("button", { name: "Boş Panel" })).toHaveCount(0);
    await expect(page.getByText(/Platform modülü/)).toBeVisible();
  }
});


test("creates a blank dashboard and keeps it in the reports list", async ({ page }) => {
  needsModules("platform");
  const { project } = await runState();
  await page.goto(`/projects/${project.id}/reports`);

  await expect(page.getByRole("heading", { name: "Raporlar", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Boş Panel", exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/reports/[^?]+\\?edit=1$`));
  await expect(page.getByRole("heading", { name: "Yeni panel", exact: true })).toBeVisible();
  await expect(page.getByRole("complementary").getByRole("heading", { name: "Paneli Düzenle" })).toBeVisible();

  await page.getByRole("link", { name: "Raporlar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/reports$`));
  await expect(page.getByRole("link", { name: /Yeni panel/ })).toBeVisible();
});

test("builds a widget dashboard without AI: a table and an extra column", async ({ page }) => {
  needsModules("platform");
  const { project } = await runState();
  await page.goto(`/projects/${project.id}/reports`);
  await page.getByRole("button", { name: "Boş Panel", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/reports/[^?]+\\?edit=1$`));
  const id = new URL(page.url()).pathname.split("/").pop()!;

  // The empty layout opens in the widget editor.
  const editor = page.getByTestId("layout-editor");
  await expect(editor.getByRole("heading", { name: "Bileşenler" })).toBeVisible();
  await editor.getByTestId("widget-add").selectOption("table");
  const card = editor.getByTestId("widget-table1");
  await expect(card).toBeVisible();
  await card.getByLabel("Veri", { exact: true }).selectOption("activity");
  await card.getByLabel("Başlık", { exact: true }).first().fill("Son etkinlikler");

  // A column the table does not have yet (the project's activity always has rows), with its own header.
  const add = card.getByTestId("widget-table1-add-column");
  if ((await add.locator('option:not([value=""])').count()) === 0) {
    // Every field is shown already: take the last column off first.
    await card.getByTestId(/^column-/).last().getByRole("button", { name: "Sütunu kaldır" }).click();
  }
  const field = await add.locator('option:not([value=""])').first().getAttribute("value");
  expect(field).toBeTruthy();
  await add.selectOption(field!);
  const column = card.getByTestId(`column-${field}`);
  await expect(column).toBeVisible();
  await column.getByLabel("Başlık", { exact: true }).fill("Ek sütun");

  // Live preview while editing: the frame shows the widget's title and the new header.
  const frame = page.frameLocator('iframe[title="Rapor paneli"]');
  await expect(frame.getByText("Son etkinlikler")).toBeVisible();
  await expect(frame.getByText("Ek sütun")).toBeVisible();

  await page.getByRole("button", { name: "Kaydet", exact: true }).click();
  await expect(page).not.toHaveURL(/edit=1/);
  const saved = await (await page.request.get(`/api/v1/projects/${project.id}/reports/${id}`)).json();
  const table = saved.layout.widgets.find((w: { id: string }) => w.id === "table1");
  expect(table.query.dataset).toBe("activity");
  expect(table.query.fields).toContain(field);
  expect(table.options.columns).toContainEqual({ field, label: "Ek sütun" });
  await expect(frame.getByText("Ek sütun")).toBeVisible();
});
