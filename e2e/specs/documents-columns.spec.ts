/**
 * #357 Documents: every piece of a file's metadata as a column. Coding fields come from the naming standard,
 * columns are searched, added, filtered and dragged into place, the choice is kept on the server per user
 * and project (survives a reload), saved as the project default, and the Excel export uses the columns in order.
 */
import { test, expect, runState } from "../support/fixtures";

test("document columns: add, filter, reorder, persist, project default, Excel export", async ({ page }) => {
  test.setTimeout(120_000);
  const { project } = await runState();
  const api = `/api/v1/projects/${project.id}`;
  const run = Date.now().toString(36);
  const field = `Bölüm${run}`;

  // A folder with a naming standard and three coded files.
  const std = await page.request.post(`${api}/naming-standards`, {
    data: {
      name: `Sütun kodlaması ${run}`,
      delimiter: "-",
      fields: [
        { name: field, type: "list", values: [{ code: "ARC", description: "Mimari" }, { code: "STR", description: "Statik" }] },
        { name: `Sıra${run}`, type: "number", digits: 3 },
      ],
    },
  });
  expect(std.ok(), await std.text()).toBe(true);
  const standardId = ((await std.json()) as { id: string }).id;
  const folderRes = await page.request.post(`${api}/folders`, { data: { parentId: project.rootFolderId, name: `Sütunlar ${run}` } });
  expect(folderRes.ok(), await folderRes.text()).toBe(true);
  const folderId = ((await folderRes.json()) as { id: string }).id;
  expect((await page.request.patch(`${api}/folders/${folderId}`, { data: { namingStandardId: standardId } })).ok()).toBe(true);
  const names = ["ARC-001.txt", "STR-002.txt", "ARC-003.txt"];
  for (const n of names) {
    const up = await page.request.post(`${api}/folders/${folderId}/files`, { multipart: { file: { name: n, mimeType: "text/plain", buffer: Buffer.from(n) } } });
    expect(up.ok(), await up.text()).toBe(true);
  }
  // Start from the built-in columns.
  await page.request.delete(`${api}/documents-columns`);
  await page.request.delete(`${api}/documents-columns/default`);

  await page.setViewportSize({ width: 1600, height: 900 });
  // The plain listing asks for nothing extra while the new columns are off.
  const first = page.waitForRequest((r) => r.url().includes(`/folders/${folderId}/contents`));
  await page.goto(`/projects/${project.id}/files/${folderId}`);
  expect(new URL((await first).url()).search).toBe("");
  const row = (n: string) => page.getByRole("row").filter({ hasText: n });
  await expect(row(names[0]!)).toBeVisible();

  // Add the coding field (from the standard) and SHA-256 through the chooser's search.
  await page.getByTestId("column-chooser").click();
  const chooser = page.getByRole("group", { name: "Sütunlar" });
  await chooser.getByTestId("column-chooser-search").fill(field);
  const withFields = page.waitForResponse((r) => r.url().includes(`/folders/${folderId}/contents?include=nameFields`));
  await chooser.getByTestId("column-group-coding").getByLabel(field).check();
  await withFields;
  await chooser.getByTestId("column-chooser-search").fill("SHA");
  await chooser.getByLabel("SHA-256").check();
  await chooser.getByTestId("column-chooser-search").fill("");
  const head = (name: string | RegExp) => page.getByRole("columnheader", { name });
  await expect(head(new RegExp(field))).toBeVisible();
  await expect(head(/SHA-256/)).toBeVisible();
  await expect(row(names[1]!)).toContainText("STR");

  // Reorder: drag SHA-256 in front of Versiyon, and move the coding field up with the arrow button.
  const order = chooser.getByTestId("column-order");
  await order.locator('li[data-key="sha256"]').dragTo(order.locator('li[data-key="version"]'));
  const headers = async () => (await page.locator("table.docs-grid thead tr").first().locator("th").allInnerTexts()).map((s) => s.trim());
  await expect.poll(async () => {
    const h = await headers();
    return h.findIndex((x) => x.startsWith("SHA-256")) < h.findIndex((x) => x.startsWith("Versiyon"));
  }).toBe(true);
  const before = await headers();
  await chooser.getByRole("button", { name: `${field} sola taşı` }).click();
  await expect.poll(async () => (await headers()).findIndex((x) => x.startsWith(field))).toBe(before.findIndex((x) => x.startsWith(field)) - 1);
  await page.keyboard.press("Escape");

  // The coding field has a value filter.
  await page.getByRole("button", { name: /Diğer/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Sütun Filtreleri" }).click();
  await page.locator(`th[data-filter="nf:${field}"] select`).selectOption("ARC");
  await expect(row(names[1]!)).toHaveCount(0);
  await expect(row(names[0]!)).toBeVisible();
  await expect(row(names[2]!)).toBeVisible();
  await page.locator(`th[data-filter="nf:${field}"] select`).selectOption("");

  // Kept on the server for this user and project: a reload (another device) shows the same columns in the same order.
  const shownOrder = await headers();
  await expect
    .poll(async () => ((await (await page.request.get(`${api}/documents-columns`)).json()) as { columns: string[] | null }).columns)
    .toContain("sha256");
  await page.reload();
  await expect(row(names[0]!)).toBeVisible();
  await expect.poll(headers).toEqual(shownOrder);

  // Excel export: the name, then the shown columns in their order.
  const exportReq = page.waitForRequest((r) => r.url().endsWith("/documents/export") && r.method() === "POST");
  const download = page.waitForEvent("download");
  await page.getByTestId("docs-export-excel").click();
  const body = (await exportReq).postDataJSON() as { columns: { title: string }[]; rows: unknown[][] };
  expect(body.columns.map((c) => c.title)).toEqual(shownOrder.filter((h) => h !== "").map((h, i) => (i === 0 ? "Ad" : h)));
  expect(body.rows).toHaveLength(3);
  expect((await download).suggestedFilename()).toBe(`Sütunlar ${run}.xlsx`);

  // Project default (project administrator): saved from the chooser; after "use the project default" it is what shows.
  await page.getByTestId("column-chooser").click();
  await chooser.getByTestId("column-save-default").click();
  await expect(chooser.getByRole("status")).toContainText("Proje varsayılanı olarak kaydedildi");
  const saved = (await (await page.request.get(`${api}/documents-columns`)).json()) as { columns: string[]; projectDefault: string[] };
  expect(saved.projectDefault).toEqual(saved.columns);
  await chooser.getByTestId("column-group-version").getByLabel("SHA-256").uncheck();
  await expect(head(/SHA-256/)).toHaveCount(0);
  await chooser.getByRole("button", { name: "Proje varsayılanına dön" }).click();
  await expect(head(/SHA-256/)).toBeVisible();
  await expect.poll(async () => ((await (await page.request.get(`${api}/documents-columns`)).json()) as { columns: string[] | null }).columns).toBeNull();

  // Leave the project as it was for the other journeys.
  expect((await page.request.delete(`${api}/documents-columns/default`)).ok()).toBe(true);
});
