/**
 * The viewer shows each model's loading progress bottom left (stage and percent) until the
 * model is fully drawn, then the line goes away. The model response is held back for a moment
 * so the line can be seen. Core only: passes with and without modules.
 */
import { test, expect, runState } from "../support/fixtures";
import { uploadIfcBuffer } from "../support/seed-files";
import { generateSiteIfc } from "../support/site-ifc";

test("model loading progress is shown in percent until the model is drawn", async ({ page, diagnostics }) => {
  void diagnostics;
  test.setTimeout(180_000);
  const { project } = await runState();
  const stamp = Date.now().toString(36);
  const ifc = await uploadIfcBuffer(page.request, project.id, project.rootFolderId, `e2e-progress-${stamp}.ifc`, Buffer.from(generateSiteIfc(1, 2).text));

  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/versions\/[^/]+\/model\?asset=/, async (route) => {
    const res = await route.fetch();
    expect(res.headers()["x-decoded-length"]).toBeTruthy();
    await held;
    await route.fulfill({ response: res });
  });

  await page.goto(`/projects/${project.id}/viewer?v=${ifc.versionId}`);
  const progress = page.getByTestId("viewer-load-progress");
  await expect(progress).toBeVisible({ timeout: 90_000 });
  await expect(progress).toHaveAttribute("data-stage", "downloading");
  await expect(progress).toContainText(`e2e-progress-${stamp}.ifc`);
  await expect(progress).toContainText("%");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  release();
  await expect(progress).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /Sığdır/ })).toBeEnabled();
});
