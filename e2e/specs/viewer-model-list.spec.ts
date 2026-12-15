/**
 * The model list of Model Görüntüleyici's IFC tab (docs/features/VIEWERS.md#model-list): "Tümü / Hiçbiri" and the
 * folder boxes, search and status filters in the address, a failed conversion's reason and "Yeniden dönüştür", a
 * model that cannot be loaded with "Tekrar dene", the list following changes made elsewhere (focus, another tab,
 * deleted models), the way back to Dokümanlar, and the phone sheet.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect, runState } from "../support/fixtures";
import { projectFile, uploadProjectFile, uploadServerIfc } from "../support/seed-files";

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
/** Models the viewer has loaded (window.__skViewer under webdriver). */
const loadedCount = (page: Page) => page.evaluate(() => (window as unknown as { __skViewer?: { loadedIds: string[] } }).__skViewer?.loadedIds.length ?? -1);
const vParam = (page: Page) => (new URL(page.url()).searchParams.get("v") ?? "").split(",").filter(Boolean);

async function makeFolder(request: APIRequestContext, projectId: string, parentId: string, name: string): Promise<string> {
  const res = await request.post(`/api/v1/projects/${projectId}/folders`, { data: { parentId, name } });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).id;
}

const S = Date.now().toString(36);
const ids: Record<string, { fileId: string; versionId: string; name: string }> = {};
let wip = "";
let folderA = "";
let folderB = "";
let folderC = "";
let badFileId = "";
const A = `Mimari ${S}`;
const B = `Mekanik ${S}`;
const C = `Toplu ${S}`;

test.describe.serial("viewer model list", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(600_000);
    const { project } = await runState();
    const contents = await (await request.get(`/api/v1/projects/${project.id}/folders/${project.rootFolderId}/contents`)).json();
    wip = contents.folders[0]?.id ?? project.rootFolderId;
    folderA = await makeFolder(request, project.id, wip, A);
    folderB = await makeFolder(request, project.id, wip, B);
    folderC = await makeFolder(request, project.id, wip, C);
    const plan: [string, string, string][] = [
      ["wall", folderA, "sample-wall.ifc"],
      ["arch", folderA, "coord-arch.ifc"],
      ["mep", folderB, "coord-mep.ifc"],
      ["ring", folderB, "coord-ring.ifc"],
      ["q", folderB, "quantities.ifc"],
      ["poz", folderB, "poz.ifc"],
    ];
    for (const [k, f, fx] of plan) ids[k] = await uploadServerIfc(request, project.id, f, fx, `${k}-${S}.ifc`);
    for (let i = 1; i <= 11; i++) ids[`c${i}`] = await uploadServerIfc(request, project.id, folderC, "sample-wall.ifc", `toplu-${i}-${S}.ifc`);
    const bad = await uploadProjectFile(request, project.id, folderA, `bozuk-${S}.ifc`, Buffer.from("not an ifc file"), "application/x-step");
    badFileId = bad.fileId;
    await expect.poll(async () => (await projectFile(request, project.id, bad.fileId)).latest.derivativeStatus, { timeout: 90_000 }).toBe("failed");
  });

  test("select all / none, folder boxes, search and filters, failed conversions, retry", async ({ page, diagnostics, allowApiFailure }) => {
    void diagnostics;
    test.setTimeout(300_000);
    const { project } = await runState();
    allowApiFailure(500, new RegExp(`/versions/${ids.ring!.versionId}/model`));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/projects/${project.id}/viewer?motor=ifc`);
    const aside = page.locator("aside.panel.left");
    await expect(aside.getByText(ids.wall!.name)).toBeVisible({ timeout: 30_000 });
    await shot(page, "01-model-list");

    // Search (Turkish case folding) narrows the list and is kept in the address.
    await aside.getByRole("searchbox", { name: "Modellerde ara" }).fill(`MİMARİ ${S}`);
    await expect(page).toHaveURL(new RegExp(`ara=M%C4%B0MAR%C4%B0`));
    await expect(aside.getByText(ids.mep!.name)).toBeHidden();
    await expect(aside.getByText(ids.wall!.name)).toBeVisible();
    await expect(aside.getByText(`bozuk-${S}.ifc`)).toBeVisible();

    // "Tümü": the ready models shown, in one address update; the failed one stays out.
    await aside.getByRole("button", { name: "Tümü" }).click();
    await expect.poll(() => vParam(page).sort()).toEqual([ids.wall!.versionId, ids.arch!.versionId].sort());
    await expect.poll(() => loadedCount(page), { timeout: 90_000 }).toBe(2);
    const headA = aside.getByRole("checkbox", { name: `${A} klasöründeki modellerin hepsi` });
    await expect(headA).toHaveAttribute("data-state", "all");
    await shot(page, "02-search-select-all");

    // One model off: the folder box shows "some"; quick clicks do not undo each other.
    await aside.getByRole("checkbox", { name: new RegExp(ids.arch!.name) }).click();
    await expect(headA).toHaveAttribute("data-state", "some");
    await expect(headA).toHaveAttribute("aria-checked", "mixed");
    await aside.getByRole("button", { name: "Hiçbiri" }).click();
    await expect.poll(() => vParam(page)).toEqual([]);
    await expect.poll(() => loadedCount(page), { timeout: 30_000 }).toBe(0);
    await headA.click();
    await expect.poll(() => vParam(page).length).toBe(2);
    await headA.click();
    await expect.poll(() => vParam(page).length).toBe(0);

    // Status filter "Hata": the failed conversion with its reason as a tooltip, "↻" for project administrators.
    await aside.getByRole("button", { name: "Temizle" }).click();
    await expect(page).not.toHaveURL(/ara=/);
    await aside.getByRole("button", { name: /^Hata/ }).click();
    await expect(page).toHaveURL(/durum=hata/);
    const badRow = aside.locator(".model-item").filter({ hasText: `bozuk-${S}.ifc` });
    await expect(badRow).toBeVisible();
    await expect(aside.getByText(ids.wall!.name)).toBeHidden();
    const reason = (await projectFile(page.request, project.id, badFileId)).latest.derivativeError ?? "";
    expect(reason).not.toBe("");
    await expect(badRow.getByTestId("model-failed")).toHaveAttribute("title", reason);
    await shot(page, "03-failed-filter");
    await badRow.getByRole("button", { name: "Yeniden dönüştür" }).click();
    await expect(aside.getByRole("status").filter({ hasText: `bozuk-${S}.ifc` })).toContainText("Dönüştürme sıraya alındı.");
    await expect.poll(async () => (await projectFile(page.request, project.id, badFileId)).latest.derivativeStatus, { timeout: 90_000 }).toBe("failed");

    // The address keeps the filters: a reload shows the same list.
    await page.reload();
    await expect(aside.getByText(`bozuk-${S}.ifc`)).toBeVisible({ timeout: 30_000 });
    await expect(aside.getByText(ids.wall!.name)).toBeHidden();
    await aside.getByRole("button", { name: "Temizle" }).click();

    // More than ten at once asks first.
    const headC = aside.getByRole("checkbox", { name: `${C} klasöründeki modellerin hepsi` });
    await headC.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("11 model birlikte açılsın mı?");
    await shot(page, "04-bulk-confirm");
    await dialog.getByRole("button", { name: /Vazgeç|İptal/ }).click();
    await expect.poll(() => vParam(page)).toEqual([]);

    // A model that cannot be loaded: a friendly line with "Tekrar dene", on the row and bottom left.
    let fail = true;
    await page.route(new RegExp(`/versions/${ids.ring!.versionId}/model`), (r) => (fail ? r.fulfill({ status: 500, body: "boom" }) : r.fallback()));
    await aside.getByRole("checkbox", { name: new RegExp(ids.wall!.name) }).click();
    await aside.getByRole("checkbox", { name: new RegExp(ids.ring!.name) }).click();
    const failure = page.getByTestId("viewer-load-error");
    await expect(failure).toContainText("Model yüklenemedi", { timeout: 60_000 });
    await expect(failure).toContainText(ids.ring!.name);
    const ringRow = aside.locator(".model-item").filter({ hasText: ids.ring!.name });
    await expect(ringRow.getByTestId("model-load-failed")).toBeVisible();
    await expect.poll(() => loadedCount(page), { timeout: 60_000 }).toBe(1);
    await shot(page, "05-load-failure");
    fail = false;
    await ringRow.getByRole("button", { name: "Tekrar Dene" }).click();
    await expect.poll(() => loadedCount(page), { timeout: 60_000 }).toBe(2);
    await expect(failure).toBeHidden();
    await page.unroute(new RegExp(`/versions/${ids.ring!.versionId}/model`));
  });

  test("the list follows changes made elsewhere; deleted models leave the address", async ({ page, context, diagnostics, allowApiFailure }) => {
    void diagnostics;
    test.setTimeout(300_000);
    const { project } = await runState();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/projects/${project.id}/viewer?motor=ifc&v=${ids.q!.versionId}`);
    const aside = page.locator("aside.panel.left");
    await expect(aside.getByText(ids.wall!.name)).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => loadedCount(page), { timeout: 90_000 }).toBe(1);

    // Another tab: a new folder with a model, one model deleted; the focus brings the list up to date.
    const newFolder = await makeFolder(page.request, project.id, wip, `Yeni ${S}`);
    const late = await uploadServerIfc(page.request, project.id, newFolder, "sample-wall-v2.ifc", `gec-${S}.ifc`);
    expect((await page.request.delete(`/api/v1/projects/${project.id}/files/${ids.poz!.fileId}`)).ok()).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(aside.getByText(late.name)).toBeVisible({ timeout: 15_000 });
    await expect(aside.getByText(`Yeni ${S}`)).toBeVisible();
    await expect(aside.getByText(ids.poz!.name)).toBeHidden();
    await shot(page, "06-after-focus-reload");

    // Both requests can race deletion in another tab. Keep 404s on live models fatal.
    allowApiFailure(404, new RegExp(`/versions/${ids.q!.versionId}/(model|geometry)$`));
    // Dokümanlar in another tab deletes the open model: its message reloads the list, the model is closed.
    const other = await context.newPage();
    await other.goto(`/projects/${project.id}/files/${folderB}`);
    await expect(other.getByText(ids.q!.name).first()).toBeVisible({ timeout: 30_000 });
    await other.evaluate(
      async ({ pid, fid }) => {
        await fetch(`/api/v1/projects/${pid}/files/${fid}`, { method: "DELETE", credentials: "same-origin" });
        const ch = new BroadcastChannel(`sitekeep.docs.${pid}`);
        ch.postMessage({ kind: "files" });
        ch.close();
      },
      { pid: project.id, fid: ids.q!.fileId },
    );
    await other.close();
    await expect(aside.getByText(ids.q!.name)).toBeHidden({ timeout: 15_000 });
    await expect.poll(() => vParam(page)).toEqual([]);
    await expect(page.getByTestId("viewer-load-errors").or(page.locator(".viewer-status"))).toContainText("Silinen veya taşınan 1 model kapatıldı.");
    await shot(page, "07-deleted-model-closed");

    allowApiFailure(404, new RegExp(`/versions/${ids.poz!.versionId}/(model|geometry)$`));
    // An address with a deleted model: no raw 404, the id leaves the address.
    await page.goto(`/projects/${project.id}/viewer?motor=ifc&v=${ids.poz!.versionId},${ids.wall!.versionId}`);
    await expect.poll(() => vParam(page), { timeout: 30_000 }).toEqual([ids.wall!.versionId]);
    await expect(page.locator(".viewer-status")).not.toContainText("404");
    await expect.poll(() => loadedCount(page), { timeout: 90_000 }).toBe(1);

    // A model still converting turns ready in the open list (polled while one is in progress).
    const data = await readFile(path.resolve(__dirname, "../../apps/server/test/fixtures/coord-mep-v2.ifc"));
    const pend = await uploadProjectFile(page.request, project.id, newFolder, `bekleyen-${S}.ifc`, data, "application/x-step");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const pendRow = aside.locator(".model-item").filter({ hasText: `bekleyen-${S}.ifc` });
    await expect(pendRow).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await projectFile(page.request, project.id, pend.fileId)).latest.derivativeStatus, { timeout: 90_000 }).toBe("ready");
    await expect(pendRow.getByRole("checkbox")).toBeEnabled({ timeout: 20_000 });
  });

  test("the way back to Dokümanlar: back link, the menu's last folder, the file panel, the panel's scroll", async ({ page, diagnostics }) => {
    void diagnostics;
    test.setTimeout(300_000);
    const { project } = await runState();
    await page.setViewportSize({ width: 1440, height: 700 });

    // Dokümanlar → "Modeli Aç": the viewer knows the folder and leads back to it.
    await page.goto(`/projects/${project.id}/files/${folderB}`);
    const row = page.getByRole("row").filter({ hasText: ids.mep!.name });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.locator("a[href*='/viewer?v=']").first().click();
    await expect(page).toHaveURL(new RegExp(`/viewer\\?v=${ids.mep!.versionId}&from=${folderB}`));
    const back = page.getByTestId("viewer-back");
    await expect(back).toHaveText(`← ${B}`);
    await shot(page, "08-back-link");
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/files/${folderB}`));

    // The file panel is in the address: back from "Modelde Aç" opens it again.
    await page.getByRole("row").filter({ hasText: ids.mep!.name }).getByText(ids.mep!.name).click();
    await expect(page).toHaveURL(new RegExp(`file=${ids.mep!.fileId}`));
    await page.getByRole("link", { name: /Modelde Aç/ }).first().click();
    await expect(page).toHaveURL(/\/viewer\?v=/);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/files/${folderB}\\?file=${ids.mep!.fileId}`));
    await expect(page.getByRole("link", { name: /Modelde Aç/ }).first()).toBeVisible();

    // The menu's Dokümanlar goes to the folder left last.
    await page.goto(`/projects/${project.id}/viewer?motor=ifc`);
    const aside = page.locator("aside.panel.left");
    await expect(aside.getByText(ids.wall!.name)).toBeVisible({ timeout: 30_000 });
    const docsNav = page.locator('[data-tour="nav-files"]').first();
    await expect(docsNav).toHaveAttribute("href", new RegExp(`/files/${folderB}$`));

    // Scroll position and closed folders are kept for this tab.
    await aside.getByRole("button", { name: new RegExp(`^${A} \\(`), expanded: true }).click();
    await expect(aside.getByText(ids.wall!.name)).toBeHidden();
    await aside.evaluate((el) => (el.scrollTop = 200));
    const before = await aside.evaluate((el) => el.scrollTop);
    expect(before).toBeGreaterThan(100);
    await page.waitForTimeout(400);
    await docsNav.click();
    await expect(page).toHaveURL(new RegExp(`/files/${folderB}`));
    await page.goBack();
    await expect(aside.getByText(ids.mep!.name)).toBeAttached({ timeout: 30_000 });
    await expect.poll(() => aside.evaluate((el) => el.scrollTop)).toBe(before);
    await expect(aside.getByText(ids.wall!.name)).toBeHidden();
    await aside.getByRole("button", { name: new RegExp(`^${A} \\(`), expanded: false }).click();
    await expect(aside.getByText(ids.wall!.name)).toBeVisible();
  });

  test("phone: the model sheet with search and filters", async ({ page, diagnostics }) => {
    void diagnostics;
    test.setTimeout(120_000);
    const { project } = await runState();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/projects/${project.id}/viewer?motor=ifc`);
    await page.getByRole("button", { name: /Modeller/ }).first().click();
    const sheet = page.locator("aside.panel.left.sheet-open");
    await expect(sheet).toBeVisible();
    await sheet.getByRole("searchbox", { name: "Modellerde ara" }).fill(B);
    await expect(sheet.getByText(ids.mep!.name)).toBeVisible({ timeout: 30_000 });
    await expect(sheet.getByText(ids.wall!.name)).toBeHidden();
    await sheet.getByRole("button", { name: "Tümü" }).click();
    await expect.poll(() => vParam(page).length).toBeGreaterThan(0);
    const width = await sheet.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(width.scroll).toBeLessThanOrEqual(width.client + 1);
    await shot(page, "09-phone-sheet");
  });
});
