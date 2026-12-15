/**
 * Model Görüntüleyici's tabs keep the viewer left behind (ModelViewer.tsx, model-motor.ts keepHiddenViewer): on a
 * desktop IFC → Autodesk → IFC shows the same loaded model at once (no new model request, the camera where it was),
 * the hidden IFC viewer is paused meanwhile, it is let go after the time limit (shortened here with the
 * `__skKeepHiddenMs` hook) and loads again on return; at phone width the tab left behind is unmounted as before.
 * The Autodesk tab needs its module; its API and frame are answered in the browser (nothing reaches Autodesk).
 */
import type { Page } from "@playwright/test";
import { test, expect, runState } from "../support/fixtures";
import { needsModules } from "../support/modules";
import { uploadServerIfc } from "../support/seed-files";

needsModules("autodesk-viewer", "connect");

type Vec3 = [number, number, number];
type Engine = import("@sitekeephq/bim-viewer").ViewerEngine;
declare global {
  interface Window {
    __skViewer?: Engine & { __mark?: string };
    __skKeepHiddenMs?: number;
  }
}

const FRAME = `<!doctype html><html><body><p>frame</p><script>parent.postMessage({ type: "ready" }, location.origin);</script></body></html>`;

async function fakeAutodesk(page: Page, projectId: string) {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const base = `**/api/v1/projects/${projectId}/autodesk-viewer`;
  await page.route(`${base}/status`, (r) =>
    r.fulfill(json({ connect: true, configured: true, connection: "ready", canManageConnection: true, viewerVersion: "7.131.0", railwayAssets: null, schedule: false })),
  );
  await page.route(`${base}/models`, (r) => r.fulfill(json({ rows: [], truncated: false, moving: false })));
  await page.route("**/ee/autodesk-viewer/frame", (r) => r.fulfill({ status: 200, contentType: "text/html", body: FRAME }));
}

const tab = (page: Page, name: "IFC (OpenBIM)" | "Autodesk") => page.getByRole("tablist", { name: "Görüntüleme motoru" }).getByRole("tab", { name });
const eye = (page: Page) => page.evaluate(() => window.__skViewer!.world.camera.three.position.toArray() as Vec3);

/** Opens the IFC tab with the wall model; counts the model downloads. */
async function openWall(page: Page, viewport = { width: 1440, height: 900 }) {
  const { project } = await runState();
  await fakeAutodesk(page, project.id);
  const ifc = await uploadServerIfc(page.request, project.id, project.rootFolderId, "sample-wall.ifc", `e2e-keep-${Date.now().toString(36)}.ifc`);
  const downloads = { n: 0 };
  page.on("request", (r) => {
    if (r.url().includes(`/versions/${ifc.versionId}/model`)) downloads.n++;
  });
  await page.setViewportSize(viewport);
  await page.goto(`/projects/${project.id}/viewer?motor=ifc&v=${ifc.versionId}`);
  await expect.poll(() => page.evaluate(() => window.__skViewer?.loadedIds.length ?? 0), { timeout: 90_000 }).toBe(1);
  await page.waitForTimeout(1500); // Fit's transition
  await page.evaluate(() => (window.__skViewer!.__mark = "first"));
  return { downloads };
}

test("desktop: IFC → Autodesk → IFC keeps the loaded model; the hidden viewer is paused", async ({ page }) => {
  test.setTimeout(180_000);
  const { downloads } = await openWall(page);
  // Fit's transition eases out: the camera at rest.
  let last: Vec3 = [NaN, NaN, NaN];
  await expect
    .poll(async () => {
      const now = await eye(page);
      const still = Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2]) < 1e-9;
      last = now;
      return still;
    }, { intervals: [300] })
    .toBe(true);
  const before = await eye(page);
  expect(downloads.n).toBe(1);

  await tab(page, "Autodesk").click();
  await expect(page.getByTestId("autodesk-viewer-tab")).toBeVisible();
  await expect(page.locator("[data-motor-pane=ifc]")).toHaveClass(/is-behind/);
  await expect(page.locator("[data-motor-pane=ifc]")).toBeHidden();
  expect(await page.evaluate(() => window.__skViewer!.paused)).toBe(true);

  await tab(page, "IFC (OpenBIM)").click();
  await expect(page.locator("[data-motor-pane=ifc]")).not.toHaveClass(/is-behind/);
  // The same engine with its model, drawing again; the Autodesk tab is kept behind (hidden).
  expect(await page.evaluate(() => [window.__skViewer!.__mark, window.__skViewer!.paused, window.__skViewer!.loadedIds.length])).toEqual(["first", false, 1]);
  await expect(page.getByTestId("autodesk-viewer-tab")).toBeHidden();
  const after = await eye(page);
  expect(Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2])).toBeLessThan(1e-6);
  await page.waitForTimeout(500);
  expect(downloads.n).toBe(1);
});

test("the hidden viewer is let go after the time limit and loads again on return", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => (window.__skKeepHiddenMs = 400));
  const { downloads } = await openWall(page);
  await tab(page, "Autodesk").click();
  await expect(page.getByTestId("autodesk-viewer-tab")).toBeVisible();
  await expect(page.locator("[data-motor-pane=ifc]")).toHaveCount(0, { timeout: 10_000 });

  await tab(page, "IFC (OpenBIM)").click();
  // A new engine (no mark) loads the model again.
  await expect
    .poll(() => page.evaluate(() => (window.__skViewer && !window.__skViewer.__mark ? window.__skViewer.loadedIds.length : 0)), { timeout: 90_000 })
    .toBe(1);
  expect(downloads.n).toBe(2);
});

test("phone width: the tab left behind is unmounted (as before)", async ({ page }) => {
  test.setTimeout(180_000);
  await openWall(page, { width: 360, height: 740 });
  await tab(page, "Autodesk").click();
  await expect(page.getByTestId("autodesk-viewer-tab")).toBeVisible();
  await expect(page.locator("[data-motor-pane=ifc]")).toHaveCount(0);
  await tab(page, "IFC (OpenBIM)").click();
  await expect(page.locator("[data-motor-pane=ifc]")).toBeVisible();
  await expect(page.locator("[data-motor-pane=autodesk]")).toHaveCount(0);
});
