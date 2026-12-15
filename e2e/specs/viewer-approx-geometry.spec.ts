/**
 * Approximate geometry of converted models (Revit through Connect; server model/geometry.ts): the badge
 * "Geometri %50 tam" in Documents' file drawer and in the model viewer's list, and the viewer's
 * "Yaklaşık geometri: Göster / Vurgula / Gizle". Core only: the IFC fixture stands in for a converted model, its
 * summary and its approximate elements come from mocked responses. The real converter: revit-model.spec.ts.
 */
import type { Page, Route } from "@playwright/test";
import { test, expect, runState } from "../support/fixtures";
import { uploadServerIfc } from "../support/seed-files";

const SLAB = "1pPHnf7cXCpPsNEnQf8_6B";
const GEOMETRY = { exact: 1, approximate: 1, hidden: 0, byReason: { box: 1 } };
const SOURCE = { format: "rvt", tool: "rvt-rs 0.25.0", sourceVersion: "2022", support: "experimental", approximated: 1, geometry: GEOMETRY };
const SHOTS = process.env.APPROX_SHOTS;

type Version = { id: string; ifcSummary: Record<string, unknown> | null };

/** The model version as if Connect had converted it from Revit. */
async function asConverted(page: Page, versionId: string) {
  const patch = (v: Version) => (v.id === versionId && v.ifcSummary ? { ...v, ifcSummary: { ...v.ifcSummary, source: SOURCE } } : v);
  await page.route(/\/api\/v1\/projects\/[^/]+\/models(\?.*)?$/, async (route: Route) => {
    const res = await route.fetch();
    const list = (await res.json()) as Version[];
    await route.fulfill({ response: res, json: list.map(patch) });
  });
  await page.route(/\/api\/v1\/projects\/[^/]+\/files\/[^/?]+$/, async (route: Route) => {
    const res = await route.fetch();
    const file = (await res.json()) as { latest?: Version };
    await route.fulfill({ response: res, json: file.latest ? { ...file, latest: patch(file.latest) } : file });
  });
  await page.route(`**/api/v1/projects/*/versions/${versionId}/geometry`, (route) =>
    route.fulfill({ json: { versionId, quality: GEOMETRY, elements: { [SLAB]: "box" } } }),
  );
}

test("a converted model shows its geometry share and its approximate elements can be highlighted or hidden", async ({ page }) => {
  test.setTimeout(180_000);
  const { project } = await runState();
  const stamp = Date.now().toString(36);
  const ifc = await uploadServerIfc(page.request, project.id, project.rootFolderId, "sample-wall.ifc", `e2e-approx-${stamp}.ifc`);
  await asConverted(page, ifc.versionId);

  // Documents: the file drawer says how much is exact, what approximate means and how to get the exact shape.
  await page.goto(`/projects/${project.id}/files/${project.rootFolderId}?file=${ifc.fileId}`);
  const note = page.getByTestId("geometry-note");
  await expect(note).toBeVisible({ timeout: 30_000 });
  const badge = note.getByTestId("geometry-badge");
  await expect(badge).toHaveText("Geometri %50 tam");
  await expect(badge).toHaveAttribute("data-level", "bad");
  await expect(badge).toHaveAttribute("title", /1 eleman \(%50\) yaklaşık çizildi: dönüştürücü kendi şeklini okuyamadı \(kayıt kutusu 1\)/);
  await expect(note).toContainText("Revit'ten IFC dışa aktarıp yükleyin");
  await expect(page.getByTestId("model-source")).toContainText("1 eleman yaklaşık şekille");
  if (SHOTS) await note.locator("xpath=ancestor::div[contains(@class,'card')][1]").screenshot({ path: `${SHOTS}/drawer.png` });

  // Model viewer: the badge in the model list, then the switch in the visibility panel.
  await page.goto(`/projects/${project.id}/viewer?v=${ifc.versionId}`);
  await expect(page.getByRole("button", { name: /Sığdır/ })).toBeEnabled({ timeout: 90_000 });
  const row = page.locator(".model-item").filter({ hasText: `e2e-approx-${stamp}.ifc` });
  await expect(row.getByTestId("geometry-badge")).toHaveText("Geometri %50 tam");
  if (SHOTS) await page.locator("aside.panel.left").screenshot({ path: `${SHOTS}/model-list.png` });

  await page.getByRole("button", { name: "Görünürlük", exact: true }).click();
  const modes = page.getByRole("radiogroup", { name: "Yaklaşık geometri" });
  await expect(modes).toBeVisible({ timeout: 30_000 });
  await expect(modes.getByRole("radio", { name: "Göster" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Dönüştürülmüş modellerde 1 eleman yaklaşık çizildi.")).toBeVisible();
  await modes.getByRole("radio", { name: "Vurgula" }).click();
  await expect(page.getByTestId("approx-legend")).toHaveText("Yaklaşık geometri · 1");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/viewer-vurgula-sitekeep.png` });
  await modes.getByRole("radio", { name: "Gizle" }).click();
  await expect(page.getByTestId("approx-legend")).toHaveCount(0);
  await expect(modes.getByRole("radio", { name: "Gizle" })).toHaveAttribute("aria-checked", "true");
  await modes.getByRole("radio", { name: "Göster" }).click();
});

test("an IFC upload has no geometry badge and no approximate geometry switch", async ({ page }) => {
  test.setTimeout(180_000);
  const { project } = await runState();
  const stamp = Date.now().toString(36);
  const ifc = await uploadServerIfc(page.request, project.id, project.rootFolderId, "sample-wall.ifc", `e2e-exact-${stamp}.ifc`);
  const geometry = page.waitForResponse((r) => r.url().endsWith(`/versions/${ifc.versionId}/geometry`));
  await page.goto(`/projects/${project.id}/viewer?v=${ifc.versionId}`);
  await expect(page.getByRole("button", { name: /Sığdır/ })).toBeEnabled({ timeout: 90_000 });
  expect(await (await geometry).json()).toEqual({ versionId: ifc.versionId, quality: null, elements: {} });
  await expect(page.locator(".model-item").filter({ hasText: `e2e-exact-${stamp}.ifc` }).getByTestId("geometry-badge")).toHaveCount(0);
  await page.getByRole("button", { name: "Görünürlük", exact: true }).click();
  await expect(page.locator(".vt-panel[aria-label='Görünürlük']")).toBeVisible();
  await expect(page.getByTestId("approx-geometry")).toHaveCount(0);
});
