/**
 * In-app feedback journeys (docs/features/FEEDBACK.md): a member of the run's project who sends feedback,
 * and the administrator who reads it under Yönetim → Geri Bildirimler.
 */
import { randomUUID } from "node:crypto";
import type { APIRequestContext, Browser, BrowserContext, BrowserContextOptions, Page } from "@playwright/test";
import { expect } from "./fixtures";

/** 1×1 PNG. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

export async function createMember(request: APIRequestContext, projectId: string): Promise<{ email: string; password: string; name: string }> {
  const s = randomUUID().slice(0, 6);
  const u = { email: `e2e-feedback-${s}@7d-cde.localhost`, password: "Geri-Bildirim!2026", name: `Ayşe Saha ${s}` };
  const created = await request.post("/api/v1/users", { data: u });
  expect(created.ok(), await created.text()).toBe(true);
  const member = await request.post(`/api/v1/projects/${projectId}/members`, { data: { email: u.email } });
  expect(member.ok(), await member.text()).toBe(true);
  return u;
}

/** A browser context signed in as someone else than the suite's administrator, Turkish, without the product tour. */
export async function signedInContext(browser: Browser, baseURL: string, email: string, password: string, options: BrowserContextOptions = {}): Promise<BrowserContext> {
  const context = await browser.newContext({ ...options, baseURL, storageState: undefined, serviceWorkers: "block" });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("cde.productTour.v1", "done");
      localStorage.setItem("cde.language", "tr");
    } catch {
      // Storage may be unavailable; the spec then fails visibly.
    }
  });
  const login = await context.request.post("/api/v1/auth/login", { data: { email, password } });
  expect(login.ok(), await login.text()).toBe(true);
  return context;
}

/** Pastes an image into the focused part of the page, as a clipboard paste from a screenshot tool does. */
export async function pasteImage(page: Page, selector: string): Promise<void> {
  await page.locator(selector).evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG.toString("base64"));
}

/** The administrator finds the record by its description, opens it, writes an internal note and sets a status. */
export async function adminReviews(page: Page, text: string, status: string): Promise<void> {
  await page.goto("/administration?tab=feedback");
  await page.getByTestId("feedback-search").fill(text);
  const row = page.getByTestId("feedback-list").getByRole("row").filter({ hasText: text });
  await expect(row).toHaveCount(1);
  await row.click();
  const detail = page.getByTestId("feedback-detail");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(text);
  await detail.getByTestId("feedback-note").fill("Yeniden üretildi; filtre durumu saklanmıyor.");
  await detail.getByTestId("feedback-note-save").click();
  await expect(detail.getByTestId("feedback-note-save")).toBeDisabled();
  await detail.getByTestId("feedback-status").selectOption({ label: status });
  await expect(row).toContainText(status);
}
