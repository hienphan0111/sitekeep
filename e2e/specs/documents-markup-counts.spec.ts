/**
 * #355 Documents list: the Markups and Issues columns (switched in the column chooser) show a PDF's
 * published markups and its open / total issues; a count opens the file in the viewer.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, runState, test } from "../support/project-features";
import { E2E_FIXTURES, uploadProjectFile } from "../support/seed-files";

test("Markups and Issues columns count a PDF's markups and issues and open the viewer", async ({ page, request }) => {
  test.setTimeout(120_000);
  const { project } = await runState();
  const api = `/api/v1/projects/${project.id}`;
  const run = Date.now().toString(36);
  const folder = await request.post(`${api}/folders`, { data: { parentId: project.rootFolderId, name: `İşaretleme ${run}` } });
  expect(folder.ok(), await folder.text()).toBe(true);
  const folderId = ((await folder.json()) as { id: string }).id;
  const name = `A-201-${run}.pdf`;
  const { fileId } = await uploadProjectFile(request, project.id, folderId, name, await readFile(path.join(E2E_FIXTURES, "takeoff-plan.pdf")), "application/pdf");
  const version = ((await (await request.get(`${api}/files/${fileId}`)).json()) as { latest: { id: string } }).latest.id;
  await uploadProjectFile(request, project.id, folderId, `bos-${run}.pdf`, await readFile(path.join(E2E_FIXTURES, "tiny.pdf")), "application/pdf");

  // Two published markups, an open issue on one of them.
  const rect = { type: "rect", color: "#ff0000", width: 2, from: [10, 10], to: [80, 80] };
  const ids: string[] = [];
  for (const pageNo of [1, 1]) {
    const m = await request.post(`${api}/versions/${version}/markups`, { data: { page: pageNo, shapes: [rect], published: true } });
    expect(m.ok(), await m.text()).toBe(true);
    ids.push(((await m.json()) as { id: string }).id);
  }
  const issue = await request.post(`${api}/issues`, { data: { title: `Kot farkı ${run}` } });
  expect(issue.ok(), await issue.text()).toBe(true);
  const issueId = ((await issue.json()) as { id: string }).id;
  expect((await request.post(`${api}/issues/${issueId}/links`, { data: { kind: "markup", targetId: ids[0] } })).ok()).toBe(true);

  // Start from the built-in columns, where Markups and Issues are on.
  await request.delete(`${api}/documents-columns`);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/projects/${project.id}/files/${folderId}`);
  const row = (n: string) => page.getByRole("row").filter({ hasText: n });
  await expect(row(name)).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "İşaretlemeler" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Sorunlar" })).toBeVisible();
  await expect(row(name).getByTestId("markup-count")).toHaveText("2");
  await expect(row(name).getByTestId("issue-count")).toHaveText("1 / 1");
  // A file without markups or issues shows nothing.
  await expect(row(`bos-${run}.pdf`).getByTestId("markup-count")).toHaveText("");

  // The tooltip has the details.
  await expect(row(name).getByTestId("issue-count")).toHaveAttribute("title", /Sorun: 1 · açık: 1/);

  // The column chooser switches a column off and on.
  await page.getByTestId("column-chooser").click();
  const relations = page.getByRole("group", { name: "Sütunlar" }).getByTestId("column-group-relations");
  await relations.getByLabel("Sorunlar").uncheck();
  await expect(page.getByRole("columnheader", { name: "Sorunlar" })).toHaveCount(0);
  await relations.getByLabel("Sorunlar").check();
  await expect(row(name).getByTestId("issue-count")).toHaveText("1 / 1");
  await page.keyboard.press("Escape");

  // The Excel export carries both columns: the markup count as a number, the issues as "open / total".
  const exportReq = page.waitForRequest((r) => r.url().endsWith("/documents/export") && r.method() === "POST");
  const download = page.waitForEvent("download");
  await page.getByTestId("docs-export-excel").click();
  const body = (await exportReq).postDataJSON() as { columns: { title: string }[]; rows: unknown[][] };
  await download;
  const titles = body.columns.map((c) => c.title);
  const exported = body.rows.find((r) => r[0] === name)!;
  expect(exported[titles.indexOf("İşaretlemeler")]).toBe(2);
  expect(exported[titles.indexOf("Sorunlar")]).toBe("1 / 1");

  // A count opens the file in the PDF viewer.
  await row(name).getByTestId("markup-count").click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/(open|view)/${version}`));
  await expect(page.locator("svg.pdf-overlay")).toBeVisible({ timeout: 30_000 });
});
