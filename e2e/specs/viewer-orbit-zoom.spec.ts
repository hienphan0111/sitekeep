/**
 * 3D viewer navigation (ESB feedback): selecting an element makes its box centre the orbit pivot
 * without moving the camera, and one wheel notch moves a bounded share of the distance to the point
 * under the cursor (bim-viewer 0.10.0).
 */
import type { Page } from "@playwright/test";
import { test, expect, runState } from "../support/fixtures";
import { uploadServerIfc } from "../support/seed-files";

type Vec3 = [number, number, number];
type Engine = import("@sitekeephq/bim-viewer").ViewerEngine;
declare global {
  interface Window {
    __skViewer?: Engine;
  }
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const eye = (page: Page) => page.evaluate(() => window.__skViewer!.world.camera.three.position.toArray() as Vec3);

async function openWall(page: Page) {
  const { project } = await runState();
  const ifc = await uploadServerIfc(page.request, project.id, project.rootFolderId, "sample-wall.ifc", `e2e-orbit-${Date.now().toString(36)}.ifc`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/projects/${project.id}/viewer?v=${ifc.versionId}`);
  await expect(page.getByRole("button", { name: /Sığdır/ })).toBeEnabled({ timeout: 90_000 });
  await expect.poll(() => page.evaluate(() => window.__skViewer?.loadedIds.length ?? 0), { timeout: 60_000 }).toBe(1);
  await page.waitForTimeout(1500); // Fit's transition
  const canvas = (await page.locator(".viewer-container canvas").first().boundingBox())!;
  return { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
}

/** Model point under a client position (the viewer's own raycast). */
function hitAt(page: Page, at: { x: number; y: number }): Promise<Vec3 | null> {
  return page.evaluate(async ({ x, y }) => {
    const v = window.__skViewer!;
    // Fragments takes the client pixels as a three.js vector (x, y); no three import in the page.
    const mouse = v.world.camera.three.position.clone().set(x, y, 0);
    const hit = await v.fragments.raycast({ camera: v.world.camera.three, mouse: mouse as never, dom: v.world.renderer!.three.domElement });
    return hit ? ([hit.point.x, hit.point.y, hit.point.z] as Vec3) : null;
  }, at);
}

test("selecting an element makes its box centre the orbit pivot; the camera stays", async ({ page }) => {
  test.setTimeout(180_000);
  const centre = await openWall(page);
  const before = await eye(page);
  await page.mouse.click(centre.x, centre.y);
  await expect.poll(() => page.evaluate(() => window.__skViewer!.orbitPivot()), { timeout: 15_000 }).not.toBeNull();
  const pivot = (await page.evaluate(() => window.__skViewer!.orbitPivot()))!;
  // The selected element's own box centre.
  const boxCentre = await page.evaluate(async () => {
    const v = window.__skViewer!;
    const [modelId, ids] = Object.entries(v.highlighter.selection.select ?? {})[0]!;
    const box = await v.fragments.list.get(modelId)!.getMergedBox([...ids]);
    const c = box.getCenter(box.min.clone());
    return [c.x, c.y, c.z] as Vec3;
  });
  expect(dist(pivot, boxCentre)).toBeLessThan(1e-6);
  expect(dist(await eye(page), before)).toBeLessThan(1e-6);
});

test("one wheel notch moves a bounded share of the distance to the point under the cursor", async ({ page }) => {
  test.setTimeout(180_000);
  const centre = await openWall(page);
  const hit = await hitAt(page, centre);
  expect(hit, "the model is under the canvas centre after Fit").not.toBeNull();
  const before = dist(await eye(page), hit!);
  await page.mouse.move(centre.x, centre.y);
  // A fast flick (macOS sends deltaY 500+) is still one notch.
  await page.mouse.wheel(0, -1200);
  await page.waitForTimeout(1200);
  const after = dist(await eye(page), hit!);
  const step = (before - after) / before;
  expect(step).toBeGreaterThan(0.05);
  expect(step).toBeLessThan(0.2);
  // And back out by about the same.
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(1200);
  expect(Math.abs(dist(await eye(page), hit!) - before) / before).toBeLessThan(0.05);
});
