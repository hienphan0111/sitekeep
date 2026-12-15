/**
 * In-app feedback on a phone (docs/features/FEEDBACK.md): no edge button, the account menu opens the panel
 * over the whole screen; a suggestion with an image is sent with a thank-you and reaches the administrators.
 */
import { expect, runState, test } from "../support/fixtures";
import { PNG, adminReviews, createMember, signedInContext } from "../support/feedback-flow";

test("phone: menu entry, full-screen panel, send", async ({ page, browser, baseURL, playwright }) => {
  const { project } = await runState();
  const member = await createMember(page.request, project.id);
  const context = await signedInContext(browser, baseURL!, member.email, member.password, playwright.devices["iPhone 13"]);
  const mp = await context.newPage();
  try {
    await mp.goto(`/projects/${project.id}/files`);
    await expect(mp.locator(".topbar-account")).toBeVisible();
    await expect(mp.getByTestId("feedback-tab")).toBeHidden();
    await mp.locator(".topbar-account").click();
    await mp.getByTestId("feedback-open").click();
    const panel = mp.getByTestId("feedback-panel");
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(Math.round(box.width)).toBe(mp.viewportSize()!.width);

    await panel.getByRole("button", { name: "Öneri / geri bildirim" }).click();
    await panel.getByRole("radio", { name: "Kullanım / tasarım" }).click();
    const text = `Telefonda menü ${Date.now().toString(36)}`;
    await panel.getByLabel("Açıklama").fill(text);
    await panel.getByTestId("feedback-file").setInputFiles({ name: "telefon.png", mimeType: "image/png", buffer: PNG });
    await expect(panel.getByTestId("feedback-thumbs").locator("figure")).toHaveCount(1);
    const send = panel.getByTestId("feedback-send");
    await expect(send).toBeInViewport();
    const sideways = await mp.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    expect(sideways).toBeLessThanOrEqual(1);
    await send.click();
    await expect(panel).toBeHidden();
    await expect(mp.locator(".toast").filter({ hasText: "Teşekkürler, geri bildiriminiz alındı" })).toBeVisible();

    await adminReviews(page, text, "İnceleniyor");
    await expect(page.getByTestId("feedback-detail")).toContainText("Kullanım / tasarım");
  } finally {
    await context.close();
  }
});
