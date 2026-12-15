/**
 * In-app feedback (docs/features/FEEDBACK.md): a project member opens the button on the right edge,
 * reports a problem with a pasted and an attached image, gets a thank-you and the panel closes; the
 * administrator reads it under Yönetim → Geri Bildirimler with its images and context, writes an internal
 * note and sets a status. The member has no list of their feedback.
 */
import { expect, runState, test } from "../support/fixtures";
import { PNG, adminReviews, createMember, pasteImage, signedInContext } from "../support/feedback-flow";

test("a member reports a problem with images; the administrator reads it", async ({ page, browser, baseURL }) => {
  const { project } = await runState();
  const member = await createMember(page.request, project.id);
  const context = await signedInContext(browser, baseURL!, member.email, member.password);
  const mp = await context.newPage();
  try {
    await mp.goto(`/projects/${project.id}/issues`);
    const tab = mp.getByTestId("feedback-tab");
    await expect(tab).toBeVisible();
    await expect(tab).toHaveText("Geri bildirim");
    await tab.click();
    const panel = mp.getByTestId("feedback-panel");
    await expect(panel).toBeVisible();
    await expect(tab).toBeHidden();

    await expect(panel.getByRole("button", { name: "Sorun bildir" })).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByRole("radio", { name: "Hata" })).toHaveAttribute("aria-checked", "true");
    const text = `Filtre kayboluyor ${Date.now().toString(36)}`;
    await panel.getByLabel("Başlık").fill(text);
    await panel.getByLabel("Açıklama").fill("Sorunlar listesinde filtre seçip sayfayı yenileyince filtre gidiyor.");
    // One image: a pasted one, then a picked one replaces it, then a screenshot replaces that.
    const thumbs = panel.getByTestId("feedback-thumbs").locator("figure");
    await expect(panel.getByText("1 görsel", { exact: false })).toBeVisible();
    await pasteImage(mp, '[data-testid="feedback-panel"] .fb-body');
    await expect(thumbs).toHaveCount(1);
    await expect(thumbs.first()).toHaveAttribute("title", /^pasted-/);
    await panel.getByTestId("feedback-file").setInputFiles({ name: "ekran.png", mimeType: "image/png", buffer: PNG });
    await expect(thumbs).toHaveCount(1);
    await expect(thumbs.first()).toHaveAttribute("title", /^ekran\.png/);
    // A GIF is refused in the browser already and keeps the image there was.
    await panel.getByTestId("feedback-file").setInputFiles({ name: "anim.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    await expect(panel.getByRole("alert")).toContainText("PNG, JPG ve WebP");
    await expect(thumbs.first()).toHaveAttribute("title", /^ekran\.png/);
    await panel.getByTestId("feedback-screenshot").click();
    await expect(thumbs).toHaveCount(1);
    await expect(thumbs.first()).toContainText("Ekran görüntüsü");
    // The context that goes with the message is shown before sending.
    const ctx = panel.getByTestId("feedback-context");
    await expect(ctx).toContainText(`/projects/${project.id}/issues`);
    await expect(ctx).toContainText(project.code);
    await expect(ctx).toContainText("Chrome");

    await panel.getByTestId("feedback-send").click();
    await expect(panel).toBeHidden();
    await expect(mp.locator(".toast").filter({ hasText: "Teşekkürler, geri bildiriminiz alındı" })).toBeVisible();
    await expect(tab).toBeVisible();
    // The `B` key opens a fresh form; Esc closes it.
    await mp.keyboard.press("b");
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel("Başlık")).toHaveValue("");
    await mp.keyboard.press("Escape");
    await expect(panel).toBeHidden();

    await adminReviews(page, text, "Planlandı");
    const detail = page.getByTestId("feedback-detail");
    await expect(detail.getByTestId("feedback-detail-images").locator("img")).toHaveCount(1);
    await expect(detail.getByTestId("feedback-detail-images")).toContainText("Ekran görüntüsü");
    await expect(detail).toContainText(member.name);
  } finally {
    await context.close();
  }
});

test("on the model viewer the button sits lower, out of the panels' way", async ({ page }) => {
  const { project } = await runState();
  await page.goto(`/projects/${project.id}/viewer`);
  const tab = page.getByTestId("feedback-tab");
  await expect(tab).toHaveClass(/fb-tab-viewer/);
  const box = (await tab.boundingBox())!;
  expect(box.y + box.height / 2).toBeGreaterThan(page.viewportSize()!.height * 0.7);
});

test("the account menu opens it too; the shortcut list names B", async ({ page }) => {
  await page.goto("/home");
  await page.locator(".topbar-account").click();
  await page.getByTestId("feedback-open").click();
  await expect(page.getByTestId("feedback-panel")).toBeVisible();
  await page.getByTestId("feedback-panel").getByRole("button", { name: "Kapat" }).click();
  await expect(page.getByTestId("feedback-panel")).toBeHidden();
  await page.keyboard.press("?");
  await expect(page.getByTestId("shortcuts-list")).toContainText("Geri bildirim panelini aç / kapat");
});
