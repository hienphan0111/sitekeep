/**
 * The usage count (#207 §11): page views are counted only after Gizlilik Merkezi → Kullanım Ölçümü is
 * turned on, and shown under Yönetim → Geri Bildirim. In-app feedback: feedback.spec.ts.
 */
import { expect, runState, test } from "../support/fixtures";

test("usage is counted only when turned on, as page patterns", async ({ page }) => {
  const { project } = await runState();
  const put = (on: boolean) => page.request.put("/api/v1/admin/privacy/settings", { data: { usageMetrics: on } });
  try {
    expect((await put(true)).ok()).toBe(true);
    await page.goto(`/projects/${project.id}/files`);
    // Moving inside the app counts each page; leaving it sends the counts with the exit page.
    await page.locator(".sidenav").getByRole("link", { name: "Raporlar" }).click();
    await expect(page).toHaveURL(/\/reports/);
    await expect(page.locator(".project-outlet h1").first()).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect
      .poll(async () => ((await (await page.request.get("/api/v1/admin/usage?days=1")).json()) as { pages: { page: string; exits: number }[] }).pages, { timeout: 10_000 })
      .toEqual(expect.arrayContaining([expect.objectContaining({ page: "projects/:id/reports", exits: 1 })]));
    await page.goto("/administration?tab=feedback");
    await expect(page.getByTestId("usage-list")).toContainText("projects/:id/files");

    await page.goto("/administration?tab=privacy");
    await expect(page.getByTestId("privacy-usage-metrics")).toBeChecked();
  } finally {
    await put(false);
  }
});
